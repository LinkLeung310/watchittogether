# Bili Together

一个给异国恋 / 异地情侣一起看 Bilibili 视频的小网站。

## 功能

- 创建房间并复制邀请链接
- 粘贴 Bilibili BV / av 视频链接并嵌入播放器
- 同步房间里的播放 / 暂停状态和建议进度
- 显示在线成员、昵称、颜色和进度
- 房间小纸条聊天

## 运行

```powershell
npm start
```

如果你的电脑不能执行 `npm start`，可以直接运行：

```powershell
.\start.ps1
```

如果 PowerShell 拦截脚本，改用：

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

也可以双击或运行：

```text
start.cmd
```

如果要发给异地的人一起看，运行：

```powershell
.\start-public.ps1
```

或双击：

```text
start-public.cmd
```

它会生成一个免费的 `trycloudflare.com` 公网链接。保持窗口打开，对方就能用这个链接进入房间。

打开：

```text
http://localhost:3000
```

如果要让远方的人访问，需要把这个服务部署到公网服务器，或用内网穿透工具把 `3000` 端口暴露出去。

## 说明

Bilibili 的嵌入播放器运行在跨域 iframe 里，网页不能可靠地直接控制它的播放、暂停和精确跳转。这个网站会同步“房间状态”和“建议进度”，双方看到提示后在播放器里手动点播放 / 暂停；点击“同步进度”时会尝试带时间参数刷新播放器。
