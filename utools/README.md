# 小灶 MFA uTools 插件

在 uTools 主搜索框输入 `mfa` 或 `xzmfa`，打开小灶 MFA 管理界面。可以用 XZ Auth 用户名和密码登录，也可以在登录页注册账号。

## 安装与调试

1. 打开 uTools 开发者工具并新建项目。
2. 选择本目录下的 [`plugin.json`](plugin.json)，启动插件调试。
3. 回到 uTools 主搜索框，输入 `mfa` 打开管理界面。

项目使用静态页面，无需安装依赖或执行构建。

## 使用

- 输入 `mfa` 或 `xzmfa` 可以搜索、新建、编辑和删除 MFA 条目，也可以给条目上传或填写图标。
- 输入 `mfalist` 打开快速复制列表，选择条目即可复制当前验证码。
- 验证码在本地生成，每 30 秒更新一次。登录后，条目通过 XZ Auth 服务获取和保存。

## 连接服务

请求由 [`preload.js`](preload.js) 发起，登录令牌保存在 uTools 的 `dbCryptoStorage` 中。连接自有兼容服务时，修改该文件中的 `BASE_URL`。
