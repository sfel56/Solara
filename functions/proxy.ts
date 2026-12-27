// 上游音乐 API 地址：可在 Cloudflare Pages 环境变量 MUSIC_API_BASE_URL 覆盖，见 api/README.md
const DEFAULT_API_BASE_URL = "https://music-api.gdstudio.xyz/api.php";
const KUWO_HOST_PATTERN = /(^|\.)kuwo\.cn$/i;
const SAFE_RESPONSE_HEADERS = ["content-type", "cache-control", "accept-ranges", "content-length", "content-range", "etag", "last-modified", "expires"];

function createCorsHeaders(init?: Headers): Headers {
  const headers = new Headers();
  if (init) {
    for (const [key, value] of init.entries()) {
      if (SAFE_RESPONSE_HEADERS.includes(key.toLowerCase())) {
        headers.set(key, value);
      }
    }
  }
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store");
  }
  headers.set("Access-Control-Allow-Origin", "*");
  return headers;
}

function handleOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,HEAD,OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Max-Age": "86400",
    },
  });
}

function isAllowedKuwoHost(hostname: string): boolean {
  if (!hostname) return false;
  return KUWO_HOST_PATTERN.test(hostname);
}

function normalizeKuwoUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (!isAllowedKuwoHost(parsed.hostname)) {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    parsed.protocol = "http:";
    return parsed;
  } catch {
    return null;
  }
}

async function proxyKuwoAudio(targetUrl: string, request: Request): Promise<Response> {
  const normalized = normalizeKuwoUrl(targetUrl);
  if (!normalized) {
    return new Response("Invalid target", { status: 400 });
  }

  const init: RequestInit = {
    method: request.method,
    headers: {
      "User-Agent": request.headers.get("User-Agent") ?? "Mozilla/5.0",
      "Referer": "https://www.kuwo.cn/",
    },
  };

  const rangeHeader = request.headers.get("Range");
  if (rangeHeader) {
    (init.headers as Record<string, string>)["Range"] = rangeHeader;
  }

  const upstream = await fetch(normalized.toString(), init);
  const headers = createCorsHeaders(upstream.headers);
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "public, max-age=3600");
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}


/* ---------- 备用搜索/封面/歌词适配器 ----------
 * 主上游（GD 音乐台等）失败时，按平台调用公开搜索接口，
 * 返回与 GD 相同格式：[{id,name,artist,album,pic_id,url_id,lyric_id,source,...}]
 * id 为洛雪取链可用的平台 ID（网易数字 id / QQ songmid / 酷我 rid /
 * 酷狗 hash / 咪咕 contentId），并多带 songmid/hash/albumId/img 等字段透传。
 */
const FALLBACK_TIMEOUT_MS = 6000;
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const MOBILE_UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

type SongItem = Record<string, unknown>;

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = FALLBACK_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetchWithTimeout(url, init);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const text = await res.text();
  return JSON.parse(text);
}

function jsonResponse(data: unknown, status = 200): Response {
  const headers = createCorsHeaders();
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers });
}

async function searchNetease(keyword: string, count: number, page: number): Promise<SongItem[]> {
  const offset = (page - 1) * count;
  const url = "https://interface3.music.163.com/api/cloudsearch/pc?s=" + encodeURIComponent(keyword) +
    "&type=1&offset=" + offset + "&limit=" + count;
  const data = await fetchJson(url, { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://music.163.com/" } });
  const songs = (data && data.result && data.result.songs) || [];
  return songs.map((song: any) => {
    const album = song.al || song.album || {};
    const img = album.picUrl || "";
    return {
      id: song.id,
      name: song.name,
      artist: (song.ar || song.artists || []).map((a: any) => a.name),
      album: album.name || "",
      pic_id: img || album.pic_str || album.picId || "",
      url_id: song.id,
      lyric_id: song.id,
      source: "netease",
      songmid: song.id,
      albumId: album.id || "",
      img,
      duration: song.dt ? Math.round(song.dt / 1000) : (song.duration ? Math.round(song.duration / 1000) : 0),
    };
  });
}

async function qqSongAlbum(songmid: string): Promise<{ albumMid: string; album: string; duration: number } | null> {
  if (!songmid) return null;
  try {
    const url = "https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?songmid=" +
      encodeURIComponent(songmid) +
      "&tpl=yqq_song_detail&format=json&g_tk=5381&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0";
    const data = await fetchJson(url, { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://y.qq.com/" } });
    const song = data && data.data && data.data[0];
    const albumMid = (song && song.album && song.album.mid) || "";
    if (!albumMid) return null;
    return { albumMid, album: (song.album && song.album.name) || "", duration: song.interval || 0 };
  } catch { return null; }
}

async function searchTencent(keyword: string, count: number, page: number): Promise<SongItem[]> {
  const payload = {
    comm: { ct: 24, cv: 0 },
    req: {
      method: "DoSearchForQQMusicDesktop",
      module: "music.search.SearchCgiService",
      param: { num_per_page: count, page_num: page, query: keyword, search_type: 0 },
    },
  };
  const url = "https://u.y.qq.com/cgi-bin/musicu.fcg?data=" + encodeURIComponent(JSON.stringify(payload));
  const data = await fetchJson(url, { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://y.qq.com/" } });
  const list = (data && data.req && data.req.data && data.req.data.body &&
    data.req.data.body.song && data.req.data.body.song.list) || [];
  if (!list.length && page <= 1) {
    // 主搜索接口常被风控返回空列表，退到 smartbox 联想接口（结果较少但可用）
    const boxUrl = "https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?format=json&key=" +
      encodeURIComponent(keyword);
    const box = await fetchJson(boxUrl, { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://y.qq.com/" } });
    const items = (box && box.data && box.data.song && box.data.song.itemlist) || [];
    // smartbox 无专辑信息，并发查单曲详情补 album mid（封面），失败保持空
    return Promise.all(items.slice(0, count).map(async (song: any) => {
      const info = await qqSongAlbum(song.mid);
      const albumMid = info ? info.albumMid : "";
      return {
        id: song.mid,
        name: song.name,
        artist: song.singer || "",
        album: info ? info.album : "",
        pic_id: albumMid,
        url_id: song.mid,
        lyric_id: song.mid,
        source: "tencent",
        songmid: song.mid,
        songId: song.id,
        albumId: albumMid,
        img: albumMid ? "https://y.gtimg.cn/music/photo_new/T002R300x300M000" + albumMid + ".jpg" : "",
        duration: info ? info.duration : 0,
      };
    }));
  }
  return list.map((song: any) => {
    const albumMid = (song.album && song.album.mid) || "";
    const img = albumMid ? "https://y.gtimg.cn/music/photo_new/T002R300x300M000" + albumMid + ".jpg" : "";
    return {
      id: song.mid,
      name: song.name,
      artist: (song.singer || []).map((a: any) => a.name),
      album: (song.album && song.album.name) || "",
      pic_id: albumMid,
      url_id: song.mid,
      lyric_id: song.mid,
      source: "tencent",
      songmid: song.mid,
      songId: song.id,
      albumId: albumMid,
      img,
      duration: song.interval || 0,
    };
  });
}

async function searchKuwo(keyword: string, count: number, page: number): Promise<SongItem[]> {
  const url = "https://search.kuwo.cn/r.s?client=kt&all=" + encodeURIComponent(keyword) +
    "&pn=" + (page - 1) + "&rn=" + count +
    "&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0" +
    "&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1";
  const data = await fetchJson(url, { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://www.kuwo.cn/" } });
  const list = (data && data.abslist) || [];
  return list.map((song: any) => {
    const rid = String(song.MUSICRID || "").replace(/^MUSIC_/, "") || String(song.DC_TARGETID || "");
    const img = song.web_albumpic_short
      ? "https://img1.kuwo.cn/star/albumcover/" + song.web_albumpic_short
      : (song.hts_MVPIC || "");
    return {
      id: rid,
      name: song.NAME || song.SONGNAME || "",
      artist: song.ARTIST || "",
      album: song.ALBUM || "",
      pic_id: img,
      url_id: rid,
      lyric_id: rid,
      source: "kuwo",
      songmid: rid,
      albumId: song.ALBUMID || "",
      img,
      duration: Number(song.DURATION) || 0,
    };
  });
}

async function searchKugou(keyword: string, count: number, page: number): Promise<SongItem[]> {
  const url = "http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=" +
    encodeURIComponent(keyword) + "&page=" + page + "&pagesize=" + count + "&showtype=1";
  const data = await fetchJson(url, { headers: { "User-Agent": MOBILE_UA } });
  const list = (data && data.data && data.data.info) || [];
  return list.map((song: any) => {
    const rawImg = (song.trans_param && song.trans_param.union_cover) ||
      song.imgurl || song.image || song.album_img || "";
    const img = String(rawImg).replace("{size}", "400").replace(/^http:\/\//i, "https://");
    return {
      id: song.hash,
      name: song.songname || "",
      artist: song.singername || "",
      album: song.album_name || "",
      pic_id: img,
      url_id: song.hash,
      lyric_id: song.hash,
      source: "kugou",
      songmid: song.album_audio_id || song.audio_id || "",
      hash: song.hash,
      albumId: song.album_id || "",
      img,
      duration: song.duration || 0,
    };
  });
}

async function searchMigu(keyword: string, count: number, page: number): Promise<SongItem[]> {
  const url = "https://jadeite.migu.cn/music_search/v2/search/searchAll?isCopyright=1&isCorrect=1&pageNo=" +
    page + "&pageSize=" + count + "&text=" + encodeURIComponent(keyword) + "&type=2";
  const data = await fetchJson(url, {
    headers: { "User-Agent": MOBILE_UA, "Referer": "https://music.migu.cn/", "channel": "0140002" },
  });
  const list = (data && data.songResultData && data.songResultData.result) || [];
  return list.map((song: any) => {
    const img = (song.imgItems && song.imgItems[0] && song.imgItems[0].img) || song.img || "";
    return {
      id: song.contentId || song.copyrightId || "",
      name: song.name || song.songName || "",
      artist: (song.singers || []).map((a: any) => a.name).join("、") || song.singer || "",
      album: (song.albums && song.albums[0] && song.albums[0].name) || song.album || "",
      pic_id: img,
      url_id: song.contentId || "",
      lyric_id: song.contentId || "",
      source: "migu",
      songmid: song.contentId || "",
      contentId: song.contentId || "",
      copyrightId: song.copyrightId || "",
      albumId: (song.albums && song.albums[0] && song.albums[0].id) || "",
      img,
      duration: song.duration || 0,
    };
  });
}

const FALLBACK_SEARCH: Record<string, (kw: string, count: number, page: number) => Promise<SongItem[]>> = {
  netease: searchNetease,
  tencent: searchTencent,
  qq: searchTencent,
  kuwo: searchKuwo,
  kugou: searchKugou,
  migu: searchMigu,
  // bilibili / joox 无备用搜索，只走主上游
};

async function fallbackSearch(source: string, keyword: string, count: number, page: number): Promise<SongItem[] | null> {
  const fn = FALLBACK_SEARCH[source];
  if (!fn || !keyword) return null;
  try {
    const list = await fn(keyword, count, page);
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    return null;
  }
}

async function fallbackPic(source: string, id: string, songmid = "", hash = "", albumId = ""): Promise<string | null> {
  if (id && /^https?:\/\//i.test(id)) return id.replace("{size}", "400");
  if (source === "tencent" || source === "qq") {
    if (id) return "https://y.gtimg.cn/music/photo_new/T002R300x300M000" + id + ".jpg";
    const info = await qqSongAlbum(songmid);
    return info ? "https://y.gtimg.cn/music/photo_new/T002R300x300M000" + info.albumMid + ".jpg" : null;
  }
  if (source === "kugou" || source === "kg") {
    if (albumId) {
      try {
        const album = await fetchJson(
          "http://mobilecdn.kugou.com/api/v3/album/info?albumid=" + encodeURIComponent(albumId) + "&format=json",
          { headers: { "User-Agent": MOBILE_UA } });
        const img = (album && album.data && album.data.imgurl) || "";
        if (img) return String(img).replace("{size}", "400").replace(/^http:\/\//i, "https://");
      } catch { /* 继续 hash 兜底 */ }
    }
    const h = hash || (/^[0-9a-f]{32}$/i.test(id) ? id : "");
    if (!h) return null;
    try {
      const data = await fetchJson(
        "http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=" + encodeURIComponent(h),
        { headers: { "User-Agent": MOBILE_UA } });
      const img = (data && (data.imgUrl || data.imgurl || data.album_img)) || "";
      return img ? String(img).replace("{size}", "400").replace(/^http:\/\//i, "https://") : null;
    } catch { return null; }
  }
  return null;
}

async function fallbackLyric(source: string, id: string): Promise<string | null> {
  try {
    if (source === "netease") {
      const data = await fetchJson(
        "https://music.163.com/api/song/lyric?id=" + encodeURIComponent(id) + "&lv=1&kv=1&tv=-1",
        { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://music.163.com/" } }
      );
      return (data && data.lrc && data.lrc.lyric) || null;
    }
    if (source === "tencent" || source === "qq") {
      const data = await fetchJson(
        "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=" +
          encodeURIComponent(id) + "&format=json&nobase64=1",
        { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://y.qq.com/portal/player.html" } }
      );
      return (data && data.lyric) || null;
    }
    if (source === "kuwo" || source === "kw") {
      const rid = id.replace(/^MUSIC_/i, "");
      const data = await fetchJson(
        "https://www.kuwo.cn/openapi/v1/www/lyric/getlyric?musicId=" + encodeURIComponent(rid),
        { headers: { "User-Agent": DESKTOP_UA, "Referer": "https://www.kuwo.cn/" } });
      const list = (data && data.data && data.data.lrclist) || [];
      if (!list.length) return null;
      return list.map((line: any) => {
        const t = Math.max(0, Number(line.time) || 0);
        const mm = String(Math.floor(t / 60)).padStart(2, "0");
        const ss = (t % 60).toFixed(2).padStart(5, "0");
        return "[" + mm + ":" + ss + "]" + (line.lineLyric || "");
      }).join("\n");
    }
    if (source === "kugou" || source === "kg") {
      if (!/^[0-9a-f]{32}$/i.test(id)) return null;
      const res = await fetchWithTimeout(
        "https://m.kugou.com/app/i/krc.php?cmd=100&keyword=&hash=" + encodeURIComponent(id) +
          "&timelength=1000&d=0.1",
        { headers: { "User-Agent": MOBILE_UA } });
      if (res.ok) {
        const text = (await res.text()).replace(/^\uFEFF/, "");
        if (/\[\d{2}:\d{2}/.test(text)) return text;
      }
      // 退路：lyrics.kugou.com search + download（base64）
      const found = await fetchJson(
        "https://lyrics.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=" +
          encodeURIComponent(id),
        { headers: { "User-Agent": MOBILE_UA } });
      const cand = found && found.candidates && found.candidates[0];
      if (!cand) return null;
      const dl = await fetchJson(
        "https://lyrics.kugou.com/download?ver=1&client=pc&id=" + encodeURIComponent(cand.id) +
          "&accesskey=" + encodeURIComponent(cand.accesskey) + "&fmt=lrc&charset=utf8",
        { headers: { "User-Agent": MOBILE_UA } });
      if (!dl || !dl.content) return null;
      const bin = atob(dl.content);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8").decode(bytes);
    }
  } catch {
    return null;
  }
  return null;
}


/* ---------- 备用取播放链接（types=url） ----------
 * 主上游失败时：网易走外链 outer/url（仅免费歌有效，服务端校验跳转目标，
 * 跳到 404/下载页视为失败）；酷我走 antiserver convert_url（实测 302 到 mp3）。
 * 其他平台无可靠公开备用，返回 null 由上层报明确错误。
 */
async function resolveRedirectAudio(url: string, referer: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": DESKTOP_UA, "Referer": referer, "Range": "bytes=0-0" },
    });
    const location = res.headers.get("location") || "";
    if (res.status >= 300 && res.status < 400 && /^https?:\/\//i.test(location) &&
        /\.(mp3|m4a|flac|ogg|aac)(\?|$)/i.test(location)) {
      return location.replace(/^http:\/\//i, "https://");
    }
    const ct = res.headers.get("content-type") || "";
    if (res.ok && /^audio\//i.test(ct)) return url;
    return null;
  } catch {
    return null;
  }
}

async function fallbackSongUrl(source: string, id: string): Promise<string | null> {
  if (!id) return null;
  if (source === "netease" || source === "wy") {
    if (!/^\d+$/.test(id)) return null;
    return resolveRedirectAudio(
      "https://music.163.com/song/media/outer/url?id=" + encodeURIComponent(id) + ".mp3",
      "https://music.163.com/");
  }
  if (source === "kuwo" || source === "kw") {
    const rid = id.replace(/^MUSIC_/i, "");
    if (!/^\d+$/.test(rid)) return null;
    return resolveRedirectAudio(
      "https://antiserver.kuwo.cn/anti.s?format=mp3&rid=" + encodeURIComponent(rid) +
        "&type=convert_url&response=res",
      "https://www.kuwo.cn/");
  }
  return null;
}

async function proxyApiRequest(url: URL, request: Request, apiBaseUrl: string): Promise<Response> {
  const apiUrl = new URL(apiBaseUrl);
  url.searchParams.forEach((value, key) => {
    if (key === "target" || key === "callback") {
      return;
    }
    apiUrl.searchParams.set(key, value);
  });

  if (!apiUrl.searchParams.has("types")) {
    return new Response("Missing types", { status: 400 });
  }

  const types = apiUrl.searchParams.get("types") || "";
  const source = (apiUrl.searchParams.get("source") || "netease").toLowerCase();
  const reqId = apiUrl.searchParams.get("id") || "";
  const reqSongmid = apiUrl.searchParams.get("songmid") || "";
  const reqHash = apiUrl.searchParams.get("hash") || "";
  const reqAlbumId = apiUrl.searchParams.get("albumId") || "";
  // id 为空时打主上游只会拿到 429/HTML，直接走备用或返回空 JSON
  if (types === "pic" && !reqId) { // songmid/hash/albumId 兜底在 fallbackPic 内
    const picUrl = await fallbackPic(source, "", reqSongmid, reqHash, reqAlbumId);
    return jsonResponse({ url: picUrl || "" });
  }
  if (types === "lyric" && !reqId && !reqHash) {
    return jsonResponse({ lyric: "" });
  }

  let upstream: Response | null = null;
  let upstreamText = "";
  try {
    upstream = await fetchWithTimeout(apiUrl.toString(), {
      headers: {
        "User-Agent": request.headers.get("User-Agent") ?? "Mozilla/5.0",
        "Accept": "application/json",
      },
    });
    upstreamText = await upstream.text();
  } catch {
    upstream = null;
  }

  const upstreamOk = !!upstream && upstream.ok;
  let upstreamJson: any = null;
  if (upstreamText) {
    try { upstreamJson = JSON.parse(upstreamText); } catch { upstreamJson = null; }
  }

  // 搜索：主上游失败/非数组/空数组时走备用搜索适配器
  if (types === "search") {
    if (upstreamOk && Array.isArray(upstreamJson) && upstreamJson.length) {
      return jsonResponse(upstreamJson);
    }
    const keyword = apiUrl.searchParams.get("name") || "";
    const count = Math.max(1, Math.min(50, Number(apiUrl.searchParams.get("count")) || 20));
    const page = Math.max(1, Number(apiUrl.searchParams.get("pages")) || 1);
    const fallback = await fallbackSearch(source, keyword, count, page);
    if (fallback) return jsonResponse(fallback);
    if (upstreamOk && Array.isArray(upstreamJson)) return jsonResponse(upstreamJson);
    return jsonResponse([]);
  }

  // 封面：主上游无 url 时用直链拼接备用
  if (types === "pic") {
    if (upstreamOk && upstreamJson && upstreamJson.url) return jsonResponse(upstreamJson);
    const picUrl = await fallbackPic(source, reqId, reqSongmid, reqHash, reqAlbumId);
    return jsonResponse({ url: picUrl || "" });
  }

  // 播放链接：主上游无 url 时走网易外链/酷我 antiserver 备用
  if (types === "url") {
    if (upstreamOk && upstreamJson && upstreamJson.url) return jsonResponse(upstreamJson);
    const songUrl = await fallbackSongUrl(source, apiUrl.searchParams.get("id") || "");
    if (songUrl) return jsonResponse({ url: songUrl, source, fallback: true });
    return jsonResponse({ error: "无法获取播放链接（主上游与备用接口均失败）", source }, 502);
  }

  // 歌词：主上游无 lyric 时走网易/QQ 备用
  if (types === "lyric") {
    if (upstreamOk && upstreamJson && upstreamJson.lyric) return jsonResponse(upstreamJson);
    const lyric = await fallbackLyric(source, reqId || reqHash);
    return jsonResponse({ lyric: lyric || "" });
  }

  if (!upstream) {
    return jsonResponse({ error: "upstream unavailable" }, 502);
  }
  const headers = createCorsHeaders(upstream.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }
  return new Response(upstreamText, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export async function onRequest({ request, env }: { request: Request; env?: { MUSIC_API_BASE_URL?: string } }): Promise<Response> {
  if (request.method === "OPTIONS") {
    return handleOptions();
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }

  const url = new URL(request.url);
  const target = url.searchParams.get("target");

  if (target) {
    return proxyKuwoAudio(target, request);
  }

  return proxyApiRequest(url, request, env?.MUSIC_API_BASE_URL || DEFAULT_API_BASE_URL);
}
