# XZ Auth MFA - Chrome 浏览器插件

微信小程序 MFA 工具的 Chrome 插件版本，支持 TOTP 验证码生成、自动填充。

## 功能特性

- 展示所有 MFA 账号及实时倒计时验证码
- 点击验证码自动复制到剪贴板
- 首次同步后使用本机缓存生成验证码，点击「刷新」同步服务端数据
- 拖动列表左侧手柄调整顺序，或聚焦手柄后按上下方向键移动
- 添加 / 编辑 / 删除 TOTP 密钥
- 手动输入 OpenID 与后端 API 同步数据
- **接管输入框**：检测页面上的 MFA 验证码输入框，注入「🔐 填入」按钮，点击即可选择账号并自动填充验证码

## 安装步骤

1. 打开 Chrome，访问 `chrome://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择本目录（`chrome-extension/`）

## 目录结构

```
chrome-extension/
├── manifest.json          # 插件清单（Manifest V3）
├── popup.html             # 弹窗页面
├── readme.md              # 本文档
├── icons/                 # 插件图标
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── src/
    ├── base32.js          # Base32 解码
    ├── hmac.js            # HMAC-SHA1（Web Crypto API）
    ├── totp.js            # TOTP 算法（RFC 6238）
    ├── api.js             # 后端 API 封装
    ├── popup.js           # 弹窗逻辑
    ├── background.js      # Service Worker
    └── content.js         # 页面注入脚本
```

## 使用说明

### 首次设置

1. 点击浏览器工具栏中的插件图标
2. 点击右上角 ⚙️，输入您的 OpenID 并保存
3. 插件会自动从服务器拉取您的 MFA 密钥列表

### 手动添加密钥

1. 点击「手动添加密钥」
2. 输入 Base32 格式的 Secret（不含 0/1/8/9 字符）
3. 填写账号名和发行方，保存

### 自动填充验证码

在含有 MFA 输入框的页面（如登录页），输入框旁会出现「🔐 填入」按钮，点击后选择对应账号即可自动填入当前验证码。

## 后端 API

与小程序共用同一套后端：`https://wx.geekz.cn:81`

| 接口 | 用途 |
|------|------|
| `/mfa/getAllToken` | 获取所有密钥 |
| `/mfa/addToken` | 添加密钥 |
| `/mfa/delToken` | 删除密钥 |
| `/mfa/editToken` | 编辑密钥 |
