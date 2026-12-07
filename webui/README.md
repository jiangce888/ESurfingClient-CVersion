# ESurfing 独立 WebUI

该目录是供原厂 Xiaomi/OpenWrt 路由器使用的独立控制台，不依赖 LuCI。

设计目标：

- 认证程序停止或崩溃时，Web 页面仍然可以打开。
- 页面先加载静态资源，随后异步连接管理 API。
- API 不可达时进入演示模式，不会显示空白页。
- 账号密码只在配置接口中传输，不写入浏览器日志。
- 日志展示会自动隐藏连续 7 位以上的敏感号码。

## API 约定

前端相对于当前页面请求 `./api/`。

### `GET api/status`

```json
{
  "version": "2.4.0-r1",
  "service": {
    "running": true,
    "state": "online",
    "pid": 1234
  },
  "network": {
    "online": true,
    "wan_ip": "10.20.218.76",
    "gateway": "10.20.195.1"
  },
  "session": {
    "authenticated": true,
    "started_at": "2026-12-07T14:55:24+08:00",
    "uptime_seconds": 3600,
    "next_reauth_at": "2026-12-08T04:30:00+08:00"
  },
  "auth_server": "14.146.227.141:7001",
  "accounts": []
}
```

### `GET api/config`

返回与 `ESurfingClient.json` 相同结构的配置。

### `POST api/config`

请求体为完整 JSON 配置。后端保存后应用新配置。

### `GET api/logs?limit=100`

返回字符串，或以下数组：

```json
[
  {
    "time": "14:55:29",
    "level": "info",
    "message": "已连接至互联网"
  }
]
```

### `POST api/action`

```json
{
  "action": "start"
}
```

支持的动作为 `start`、`stop`、`restart`。

## 原厂路由器部署建议

原厂根分区为只读，程序应放在 `/data/esurfing/`：

```text
/data/esurfing/
├── bin/
├── web/
├── run/
├── logs/
└── config/
```

Web 管理进程与认证进程必须分开管理。Web 管理进程应由持久化的
`/etc/crontabs/root` 或防火墙 include 脚本幂等拉起，不能依赖认证进程存活。

管理界面建议：

- 仅监听局域网地址。
- 使用独立端口，例如 `8890`。
- 增加管理密码或短期访问令牌。
- 不修改原厂 nginx 路由，避免影响 Xiaomi 管理后台。

开发预览：

```text
http://管理地址:端口/?demo=1
```

直接以 `file:` 打开 `index.html` 时也会自动进入演示模式。
