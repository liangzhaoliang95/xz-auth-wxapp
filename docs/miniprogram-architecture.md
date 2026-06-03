# MFA 小程序架构分析文档

## 概述

这是一个基于微信小程序的多因素认证（MFA/TOTP）工具。用户通过微信登录获取 openId，然后通过后端 API 同步 TOTP 密钥列表，在本地实时生成 6 位验证码。

---

## 目录结构

```
miniprogram/
├── app.js              # 小程序入口
├── config.js           # 后端 API 基础地址配置
├── pages/
│   ├── index/          # 首页：展示验证码列表
│   └── edit/           # 编辑页：新增/修改 token
└── utils/
    ├── totp.js         # TOTP 算法实现
    ├── base32.js       # Base32 编解码
    ├── hmac.js         # HMAC-SHA1 实现（jsSHA 库）
    └── util.js         # 工具函数
```

---

## TOTP 算法流程

### 标准（RFC 6238）

```
TOTP(K, T) = HOTP(K, T)
           = Truncate(HMAC-SHA1(K, T)) mod 10^6
```

其中：
- `K`：Base32 解码后的密钥字节串
- `T`：时间计步器 = floor(Unix时间戳 / 30)

### 代码实现（totp.js）

```javascript
// 1. 时间计步器
timecode(time) → floor(unixSeconds / 30)

// 2. 生成验证码
generate(timenow, token):
  key   = base32.decode(token.toUpperCase())   // Base32 → 字节串
  hmac  = HMAC-SHA1(key, int_to_bytestring(timenow))
  offset = hmac[19] & 0x0F                     // 动态截断偏移
  code   = (hmac[offset..offset+3] & 0x7FFFFFFF) % 10^6
  return zero_pad(code, 6)

// 3. 合法性检查（now函数）
// Base32 字符集不含 0/1/8/9，含这些字符的 secret 视为非法
```

### 关键参数

| 参数 | 值 |
|------|-----|
| 算法 | HMAC-SHA1 |
| 步长 | 30 秒 |
| 位数 | 6 位 |
| 密钥编码 | Base32（字符集：A-Z, 2-7） |

---

## 数据结构

### Token 对象

```typescript
interface Token {
  _id?: string;       // 后端数据库 ID
  secret: string;     // Base32 编码的 TOTP 密钥
  issuer: string;     // 发行方（如 GitHub, Google）
  account: string;    // 账户名（如 user@example.com）
  logo_url: string;   // 图标 URL
  code?: string;      // 运行时生成的验证码（不持久化）
}
```

### 本地缓存

使用 `wx.setStorageSync('tokens', tokens)` 缓存 token 列表，避免每次重新请求 API。
使用 `wx.setStorageSync('openId', openId)` 缓存用户身份标识。

---

## 后端 API 接口

基础 URL：`https://wx.geekz.cn:81`

| 接口 | 方法 | 说明 |
|------|------|------|
| `/usr/nc/doLogin` | POST | 微信登录，code → openId |
| `/mfa/getAllToken` | POST | 获取用户所有 token |
| `/mfa/addToken` | POST | 新增 token |
| `/mfa/delToken` | POST | 删除 token |
| `/mfa/editToken` | POST | 编辑 token |
| `/mfa/getToken` | POST | 获取单个 token |
| `/mfa/checkTokenExist` | POST | 检查 token 是否已存在 |
| `/mfa/uploadPic` | POST | 上传图标 |

### 通用请求格式

```json
{
  "openId": "用户标识",
  "mfa": { Token 对象 }
}
```

### 通用响应格式

```json
{
  "code": 0,       // 0 成功，非 0 失败
  "obj": {}        // 数据载体
}
```

---

## 首页（index）核心逻辑

1. **初始化**：检查本地是否有 `openId`，没有则通过微信 API 登录获取
2. **加载 token**：优先从本地缓存读取，否则请求 `/mfa/getAllToken`
3. **验证码更新**：`setInterval` 每秒执行，每 30 秒整点重新生成验证码
4. **倒计时**：`当前秒数 % 30`，用 6 个点表示剩余时间段
5. **添加 token**：通过扫码获取 `otpauth://totp/...` 格式的 URL，解析 `secret` 和 `account`
6. **复制验证码**：长按验证码区域
7. **编辑/删除**：长按 token 条目弹出操作菜单

---

## otpauth URL 格式

```
otpauth://totp/{account}?secret={secret}&issuer={issuer}
```

示例：
```
otpauth://totp/user@github.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub
```

解析函数（util.js）：
- `getQueryByName(url, 'secret')` → 提取 secret
- `getQueryByName(url, 'issuer')` → 提取 issuer  
- `getAccount(url)` → 提取账户名（`?secret=` 前的路径部分）
