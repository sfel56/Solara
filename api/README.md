# API 配置说明

本站的接口相关配置都集中在这个 `api/` 文件夹，改完重新部署（Cloudflare Pages 连接仓库会自动部署）即可，不用动播放器主体代码。

## 文件一览

| 文件 | 作用 |
| --- | --- |
| `api/config.js` | 前端配置：API 地址、搜索来源、洛雪音源开关与预设清单 |
| `api/lx-source.js` | 洛雪（LX Music）音源适配层，一般不用改 |
| `functions/proxy.ts` | Cloudflare Pages Function，把前端 `/proxy` 请求转发到上游音乐 API |

## 改 API 地址

两种改法，任选其一：

1. **改上游地址（推荐，不改代码）**：在 Cloudflare Pages 项目 → Settings → Environment variables 里添加
   `MUSIC_API_BASE_URL`，值为上游接口地址（默认 `https://music-api.gdstudio.xyz/api.php`）。
   保存后重新部署生效。前端仍然请求本站 `/proxy`，由 Function 转发，避免跨域问题。
2. **改前端请求地址**：编辑 `api/config.js` 的 `apiBaseUrl`。默认 `"/proxy"`；
   如果你有支持跨域、且协议兼容（`types=search/url/lyric/pic`，参数 `source/id/br/name/count/pages`）的接口，
   可以直接填它的完整地址。

## 改搜索来源

编辑 `api/config.js` 的 `sources` 数组，每项 `{ value, label }`：
`value` 必须与上游 API 的 `source` 参数一致（如 `netease`、`kuwo`、`joox`、`bilibili`），
`label` 是界面上显示的名字。增删后刷新页面即可；已保存的旧来源若不在列表中会自动回退到第一项。

## 洛雪音源

### 导入方法

打开页面右下角「音源」按钮，三种方式任选：

- **预设一键导入**：`api/config.js` 的 `lx.presets` 里预置了一批洛雪音源直链，选一个点导入。
- **粘贴直链导入**：填音源 `.js` 文件的直链（需支持跨域下载，不支持时会提示改用本地文件）。
- **本地文件导入**：选择手机/电脑上下载好的音源 `.js` 文件。

导入成功后脚本会保存在浏览器 localStorage，下次打开自动恢复。面板里可停用或清除。
`api/config.js` 里 `lx.enabled` 控制是否显示该功能，`lx.preferLx` 控制是否优先用洛雪取链。

### 工作方式与限制

- **只负责取播放链接，不负责搜索**：搜索、歌词、封面仍走原 API；播放和下载时优先让洛雪音源
  按平台（网易云 `wy`、酷我 `kw`、QQ `tx`、酷狗 `kg`、咪咕 `mg`）返回音频直链。
- **哔哩哔哩、JOOX 没有对应洛雪平台**，这两类歌曲自动走原 API。
- 洛雪取链失败、超时（10 秒）或音源未声明该平台时，**自动回退原 API**，不影响播放。
- 音质按 128→128k、192→192k、320→320k、无损→flac 映射；音源声明的音质里没有时会降级到最接近的一档。
- 音源脚本运行在 `sandbox="allow-scripts"` 的隐藏 iframe 中（不带 `allow-same-origin`），
  拿不到本站的 localStorage、cookie 和页面内容；但它会向第三方服务器发请求，**只导入你信任的音源**。
- `lx.utils` 提供了 `buffer`（from / bufToString，支持 utf8/base64/hex）和 `zlib`（inflate/deflate，
  依赖浏览器 CompressionStream）；`crypto`（md5/aes 等）**未实现**，依赖它的音源会取链失败并回退原 API。
- 音源可用性取决于脚本维护者与上游接口，本站不保证任何预设长期有效；失效时换一个预设或清除即可。
