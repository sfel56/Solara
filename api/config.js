// Solara API 配置 —— 改接口地址、搜索来源、洛雪音源预设都改这里，详见 api/README.md
window.SOLARA_CONFIG = {
  // 前端请求音乐 API 的基础地址。默认走本站 Cloudflare Pages Function 代理 /proxy；
  // 如需直连其他兼容接口（types=search/url/lyric/pic 协议），改成该接口地址即可。
  apiBaseUrl: "/proxy",

  // 搜索来源（value 需与上游 API 的 source 参数一致）
  sources: [
    { value: "netease", label: "网易云音乐" },
    { value: "tencent", label: "QQ音乐" },
    { value: "kuwo", label: "酷我音乐" },
    { value: "kugou", label: "酷狗音乐" },
    { value: "migu", label: "咪咕音乐" },
    { value: "bilibili", label: "哔哩哔哩" },
    { value: "joox", label: "JOOX音乐" }
  ],

  // 洛雪（LX Music）音源适配
  lx: {
    enabled: true,    // 是否启用洛雪音源功能（右下角“音源”按钮）
    preferLx: true,   // 已导入音源时，播放/下载优先用洛雪取链，失败自动回退原 API
    autoImport: true, // 未导入过音源时，打开页面自动按 presets 顺序导入第一个能初始化成功的
    maxTry: 8,        // 自动导入/顺序尝试播放时最多尝试的预设音源个数（单个超时 8 秒）
    // 一键导入预设（直链）。可增删；只导入你信任的音源脚本。
    presets: [
      { name: "洛雪音源 · FeiChangDao", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/feichangdao/latest.js" },
      { name: "洛雪音源 · Fish", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/fish/latest.js" },
      { name: "洛雪音源 · Flower", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/flower/latest.js" },
      { name: "洛雪音源 · Grass", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/grass/latest.js" },
      { name: "洛雪音源 · HelloWorld", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/helloworld/latest.js" },
      { name: "洛雪音源 · HuanYin", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/huanyin/latest.js" },
      { name: "洛雪音源 · HuiBQ", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/huibq/latest.js" },
      { name: "洛雪音源 · HYW", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/hyw/latest.js" },
      { name: "洛雪音源 · IKun", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/ikun/latest.js" },
      { name: "洛雪音源 · JieXiang", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/jiexiang/latest.js" },
      { name: "洛雪音源 · JuHe", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/juhe/latest.js" },
      { name: "洛雪音源 · QDY", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/qdy/latest.js" },
      { name: "洛雪音源 · QingLiang", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/qingliang/latest.js" },
      { name: "洛雪音源 · SixYin", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/sixyin/latest.js" },
      { name: "洛雪音源 · SuYin", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/suyin/latest.js" },
      { name: "洛雪音源 · XingHai", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/xinghai/latest.js" },
      { name: "洛雪音源 · XingLan", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/xinglan/latest.js" },
      { name: "洛雪音源 · YuNingXi", url: "https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/yuningxi/latest.js" },
      { name: "洛雪音源1 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源1.js") },
      { name: "洛雪音源2 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源2.js") },
      { name: "洛雪音源3 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源3.js") },
      { name: "洛雪音源4 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源4.js") },
      { name: "洛雪音源5 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源5.js") },
      { name: "洛雪音源6 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源6.js") },
      { name: "洛雪音源7 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源7.js") },
      { name: "洛雪音源8 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源8.js") },
      { name: "洛雪音源9 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源9.js") },
      { name: "洛雪音源10 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源10.js") },
      { name: "洛雪音源11 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源11.js") },
      { name: "洛雪音源12 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源12.js") },
      { name: "洛雪音源13 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源13.js") },
      { name: "洛雪音源14 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源14.js") },
      { name: "洛雪音源15 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源15.js") },
      { name: "洛雪音源16 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源16.js") },
      { name: "洛雪音源17 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源17.js") },
      { name: "洛雪音源18 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源18.js") },
      { name: "洛雪音源19 (ToolBox)", url: encodeURI("https://gh-proxy.org/raw.githubusercontent.com/shixin-9426/ToolBox/refs/heads/main/洛雪音源19.js") }
    ]
  }
};
