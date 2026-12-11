# 小灶 MFA uTools 插件

输入 `mfa` 或 `xzmfa` 打开插件。插件复用现有小灶账号体系和 MFA 服务，支持：

- 登录、注册和退出
- 获取当前账号下的 MFA 列表
- 本地生成并复制 6 位 TOTP 验证码
- 搜索、新建、编辑、删除 MFA
- 上传或填写条目 Logo

## 调试

1. 打开 uTools 开发者工具。
2. 新建项目并选择 `utools/plugin.json`。
3. 开启“退出到后台立即结束运行”，以便每次进入时加载最新代码。
4. 在 uTools 主搜索框输入 `mfa` 或 `xzmfa`。

插件是纯静态项目，不需要安装依赖或执行构建。网络请求由 `preload.js` 发起，登录 token 使用 `utools.dbCryptoStorage` 加密保存。
