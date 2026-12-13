# 小灶 MFA（XZ Auth）

小灶 MFA 用来管理两步验证密钥。三个客户端通过 XZ Auth 服务同步 MFA 条目，并在本地生成每 30 秒更新的 6 位 TOTP 验证码。

| 客户端 | 使用说明 |
| --- | --- |
| DBX 插件 | [安装、连接配置和源码打包](dbx-plugin/README.md) |
| uTools 插件 | [导入插件、管理验证码和快速复制](utools/README.md) |
| 微信小程序 | [扫码体验、日常操作和开发调试](miniprogram/README.md) |

仓库提供客户端源码。登录、密钥同步和图标上传依赖兼容的 XZ Auth 服务。仓库还保留了 [Chrome 扩展源码](chrome-extension/readme.md)。

## 界面预览

### DBX 插件

![DBX 工作台中的小灶 MFA](screenshots/dbx.png)

### uTools 插件

![uTools 中的小灶 MFA 管理界面](screenshots/utool.png)

### 微信小程序

<img src="screenshots/qrCode.jpg" width="160" alt="小灶 MFA 微信小程序码">

## 许可证

[MIT](LICENSE)。DBX 插件内置的 jsQR 使用 [Apache-2.0](dbx-plugin/ui/vendor/jsQR.LICENSE)。
