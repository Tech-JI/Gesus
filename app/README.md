# Gesus 安卓预览版

[English](README.en.md) · [真机验证和已知限制](AUDIT.md)

手机端使用 Android System WebView 和 Google Material Web 的 Material Design 3 组件。首页、校历数据、Canvas 解析与内置扩展和桌面端共用代码。安装包不含桌面 CEF、Rust 可执行文件或桌面字体。

| 首页                                   | 标签总览                                 | 周课表                                       | 月历                                       |
| -------------------------------------- | ---------------------------------------- | -------------------------------------------- | ------------------------------------------ |
| ![深色首页](screenshots/home-dark.png) | ![深色标签页](screenshots/tabs-dark.png) | ![深色周课表](screenshots/schedule-dark.png) | ![深色月历](screenshots/calendar-dark.png) |
| ![浅色首页](screenshots/home.png)      | ![浅色标签页](screenshots/tabs.png)      | ![浅色周课表](screenshots/schedule.png)      | ![浅色月历](screenshots/calendar.png)      |

图中是 360 × 780 离线预览，使用示例课表和待办，未连接真实账号。另可查看 [搜索](screenshots/search-dark.png)、[单标签](screenshots/tab-single-dark.png)、[列表](screenshots/tabs-list-dark.png)、[隐私标签](screenshots/private-tabs.png)、[隐私首页](screenshots/private.png)、[我的](screenshots/profile-dark.png)、[Canvas 深色](screenshots/canvas-dark.png)、[Canvas 浅色](screenshots/canvas.png) 和 [Canvas Plus 设置](screenshots/canvas-plus.png)。验证结果与真机待测项见[本轮审计](AUDIT.md)。

## 手机上怎么用

- **效率** 默认显示周历。左右滑动日期区切周或切月，切换周课表、周历和月历时保留选中的日期。月历用圆点标记有安排的日期。点日期或课表色块，查看时间、地点、校历、作业截止时间及本机待办。点「＋ 待办」直接为这一天添加任务。勾选本机待办不会提交 Canvas 作业。
- **标签页** 点底部的数字打开总览。左上角搜索，右上角切换网格或列表、恢复刚关闭的普通标签。下方可后退、前进、新建或完成。新标签打开首页，首屏显示前八个快捷入口，点「全部」展开。可在「我的 → 设置 → 启动时」开启恢复网页标签。最多恢复 32 个网址，网页表单和网页内部历史不随进程重启恢复。
- **图标大小** 在首页「快捷入口」右侧点「编辑」。默认 32 px，可在 75% 到 150% 之间拖动或按 5% 微调，对应 24 到 48 px。图标使用与桌面相同的单色线条，标签名称大小不变，搜索和标签预览同步缩放。大小在本机即时保存。[紧凑首页](screenshots/home-compact.png) · [调节预览](screenshots/icon-size-dark.png)
- **我的** 切换跟随系统、浅色或深色，也可管理校园账号、书签、历史、下载、稍后阅读、扩展和设置。查看网页时还可以收藏、分享和查找。刷新在顶部地址栏内，点搜索框可访问首页的前四个快捷入口。
- **界面语言** 新安装时中文系统使用简体中文，其他系统使用英语。在「我的 → 设置 → 语言」切换，切换结果保存在本机。隐私窗口跟随系统语言。
- **手势** 首页或效率页滚到顶部后下拉刷新。下拉「我的」标题可以收起面板。按系统返回先退出弹窗、搜索或布局编辑，再按浏览历史返回。最后一个标签没有后退记录时，应用退到后台。在未编辑的地址栏向右滑后退、向左滑前进。网页也可以从左右边缘靠内的位置向屏幕中间滑动。系统返回手势和网页内的横向滚动可能优先响应。
- **数据迁移** 支持书签 HTML、首页布局和本机便签与待办备份。不同设备分别保存登录和偏好，没有自动跨设备同步。

### 隐私浏览

Android 9 及以上设备支持隐私浏览。进入总览后轻点或拖动顶部分段开关，也可以在卡片区向右滑查看隐私组、向左滑回普通组。切换后仍在总览中。点「＋」新建当前模式的标签页，点卡片或「完成」进入页面。

隐私窗口使用独立的进程和 WebView 数据目录。隐私网页仍可使用网站本身的 JavaScript。应用停用历史记录、会话恢复、网页缩略图、校园同步、交我办跳转、扩展和文件传输。点底部「普通浏览」可保留当前会话并返回普通窗口。点「结束」确认，或关闭最后一个隐私标签即可结束会话。系统回收进程也可能使隐私标签消失。

网站数据可能临时落盘。结束后，新会话使用新的目录，普通窗口恢复时清理已退出进程的临时目录。被系统强制终止或文件仍被占用时，清理可能推迟。隐私浏览不隐藏网络流量，网站和网络管理员仍可能看见访问。

### 交我办与校园服务

在「我的」中点「交我办登录」。首次使用需阅读并同意校园服务授权。Gesus 打开交大 Canvas 的 OpenID Connect 入口，在学校认证页就绪后自动唤起已安装的交我办。请本人核对授权请求并确认，返回 Gesus 后原标签继续登录。已有有效会话时学校可能直接进入 Canvas。取消授权或未安装交我办时，可在原页面继续网页登录。只浏览网页无需授权。

跨应用登录参考 [SJTU Running Man 的 Android 登录实现](https://github.com/JackyTJie/SJTURunningMan_Advanced_Edition/blob/main/apps/android/app/src/main/java/com/sjtu/runner/login/LoginActivity.kt)。只有用户主动发起的登录才会尝试自动跳转一次。仅前台普通标签中的交大 jAccount 登录页可以用学校生成的一次性链接打开 `edu.sjtu.infoplus.taskcenter`。登录由学校验证，应用通过 Canvas 个人资料接口确认会话。教务、选课、MyDegree、二课、校园卡和邮箱可能需要在「我的 → 校园账号」中分别打开官网登录，再刷新对应组件。校园卡和邮箱另行开启。校级活动通过官网查看，学院活动和二课成绩单有独立读取入口。

本地界面与网页使用不同的 WebView。原生接口仅挂载在打包的本地界面中。校园查询由 [Policy.kt](src/main/java/org/techji/gesus/Policy.kt) 限定请求路径、方法和授权条件。关闭校园同步会保留网站登录。下载和文件导入使用 Android 系统文件选择器。

### 扩展

「我的 → 扩展」可访问 Canvas Plus、Booking Plus、Project Plus、快捷登录和媒体工具。网页阅读配色在外观设置里。Canvas 可查看课程、任务、成绩和文件归档，课程正文与宽表格针对窄屏单独排版。各网站的可用功能仍受账号权限和页面版本影响。

「我的 → 扩展 → 站点脚本」支持导入可信的 `.user.js` 文件。每份上限 128 KiB，最多 10 份，默认关闭。启用并刷新页面后，脚本可以读取和修改指定网站里已登录的内容。仅支持单个精确的 HTTPS 域名和 `@grant none`，不支持通配域名、远程依赖、jAccount 登录页和应用内部页面。

```js
// ==UserScript==
// @name 放大示例站点正文
// @match https://example.org/*
// @grant none
// ==/UserScript==
document.body.style.fontSize = "18px";
```

当前仅浏览 HTTPS 站点。Chrome CRX、扩展后台服务、桌面多窗口和 MCP 尚未移植。

## 构建

需要 Node.js 22.12+、JDK 17 或 21、Android SDK 36。配置 `JAVA_HOME` 和 `ANDROID_HOME`，或在 Android Studio 中打开本目录并配置 SDK。Android 最低 API 26，设备需要较新的 Android System WebView。

从仓库根目录执行以下命令。Gradle 会自动打包网页资源，开发调试无需启动本地服务器。

```sh
npm ci --prefix desktop
npm ci --prefix app
cd app
./gradlew assemblePreview
```

- `build/outputs/apk/preview/Gesus-preview.apk` 开启 R8 优化，使用本机调试密钥签名，包名为 `org.techji.gesus.preview`，用于试装。
- `./gradlew assembleDebug` 生成可调试包。Debug 与 Preview 的应用数据分开。
- `./gradlew checkApkSize` 构建未签名的 Release APK，超过 1.5 MiB 时报告失败。正式发布需配置单独的签名。

### 为什么安装包只有约 1 MB

手机系统提供 WebView 浏览器内核和字体。APK 里主要是压缩后的界面、校历、PDF 解析和扩展代码，另有少量 Kotlin 编译代码和 Android 资源。R8 会移除未使用的代码和资源。桌面版则随安装包分发 Chromium 嵌入式框架（CEF）、语言包和独立的桌面程序。

安装包大小只表示下载量。WebView、网站数据、缓存和运行内存都会额外占用设备资源。

### GitHub Actions

[Android APK](../.github/workflows/android.yml) 可手动运行，向 `dev-app` 推送代码也会单独构建预览版。创建 PR 或向 `main` 推送时，CQ 根据文件变动选择任务。仅改手机代码时只跑 Android 作业和公共检查。作业复用 Gradle 与 npm 缓存，运行类型检查、单元测试、精简版手机回归、签名与包体核对。下载 `android-preview` 构件里的单个 APK，保留 5 天。CI 使用临时调试密钥，签名不一致时无法直接覆盖本机安装。

发布标签前需在仓库中配置 `ANDROID_KEYSTORE_BASE64`、`ANDROID_STORE_PASSWORD`、`ANDROID_KEY_ALIAS` 和 `ANDROID_KEY_PASSWORD`。密钥仅供正式发布使用。全部未配置时只发布桌面版，配置不全时中止。正式 APK 纳入现有发布清单和校验文件。

当前 APK 没有原生 `.so`。若未来加入原生库，仅保留 `arm64-v8a` 和 `armeabi-v7a`，继续只构建一个包。

## 验证

```sh
# 在 app 目录运行
npm run check
./gradlew testDebugUnitTest lintDebug checkApkSize
npm test -- --quick
npm test
```

`--quick` 用最窄竖屏运行两种主题的页面检查，保留语言切换、登录入口和手势回归。完整测试还覆盖其他尺寸和横屏。离线测试使用 Playwright 和 Chrome。可通过 `CHROME_PATH` 指定本机浏览器，通过 `SCREENSHOTS` 指定截图输出目录。测试包含中英文、窄屏和横屏、22 个首页组件、日程和标签操作、站点脚本、Canvas 总览与课程子页。测试数据和原生消息均由本地模拟提供。

同一台电脑有多台设备时，先用 `adb devices -l` 核对型号和序列号，再用 `adb -s <序列号> install -r build/outputs/apk/preview/Gesus-preview.apk` 安装到指定设备。真机验收还应覆盖安装及未安装交我办两种情况、登录后返回原标签、教务课表与调课、Canvas 登录态、文件选择和下载、旋转与软键盘、系统返回手势和低内存恢复。
