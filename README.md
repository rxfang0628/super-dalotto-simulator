# 超级大乐透模拟器

## 本地打开

双击 `index.html` 可以使用单机模式。

## 本地运行

安装 Node.js 20 或更高版本后，在项目目录执行：

```bash
npm install
npm start
```

打开 `http://localhost:3000`。本地数据会保存到 `data/game.json`；`.gitignore` 会阻止它被上传到 GitHub。

## Render 部署与持久化

网页采用每 5 秒同步一次奖池的 HTTP 接口。Render 免费服务的本地文件可能在重启、实例替换或重新部署时丢失，因此要在 Render 为 Web Service 配置 `DATABASE_URL`：

1. 在 Render Dashboard 创建 PostgreSQL 数据库。
2. 打开 Web Service → **Environment** → **Add Environment Variable**。
3. Key 填 `DATABASE_URL`，Value 粘贴 PostgreSQL 数据库的 Internal Database URL，然后保存。
4. 在 Web Service → **Manual Deploy** → **Deploy latest commit** 重新部署。

启动时会自动建表并初始化奖池。已有的临时文件数据不会自动迁移进数据库；首次启用数据库时会按 5000 万初始化。之后刷新网页、服务器重启和代码重新部署都会从数据库恢复奖池、玩家和开奖记录。请在 Render 数据库页面查看备份和到期策略。

如果 Render 的 **Blueprint** 页面要求 `DATABASE_URL`，创建数据库后将数据库的 Internal Database URL 填入该环境变量，再创建或部署 Web Service。不要公开或提交这个 URL。

所有人进入页面都会获得唯一账号，初始密码统一为 `cjdlt666`。页面使用 HttpOnly 登录 Cookie，账号密码输入只用于登录；修改账号会检查唯一性，玩家自己的投注和记录跟账号一起保留。每个玩家累计在线 15 分钟获得 ¥50，同账号多标签页不会重复计算同一段在线时间。

## 游戏同步说明

- 每 5 秒自动同步余额、总投注数和共享奖池。
- 投注金额进入奖池，开奖后返奖并从奖池扣除。
- 一期只生成一组开奖号码，用来结算所有玩家的待开奖投注。
- 当应付奖金超过奖池余额时，按各中奖票面奖金比例分配，避免奖池变成负数。
- 修改代码并推送到 Render 连接的 GitHub 分支后，Render 自动部署；更新页面即可看到新版本。

### 号码不显示时的公网更新

如果公网页面显示“投注区”但没有号码，先检查浏览器控制台是否出现 `script.js` 的语法错误。请把项目中的 `index.html`、`styles.css`、`script.js`、`server.js`、`package.json`、`package-lock.json`、`render.yaml` 和 `README.md` 一起上传到 Render 连接的 GitHub 仓库根目录，并提交（Commit changes）。Render 通常会自动开始新的部署；也可以在 Render 的 **Manual Deploy → Deploy latest commit** 手动触发。

部署完成后，用 `https://你的域名.onrender.com/?v=2` 打开，或按 `Ctrl+F5` 强制刷新。正常页面应当显示前区 35 个和后区 12 个号码；浏览器控制台不应再有 `script.js` 的 `SyntaxError`。

这个项目是娱乐模拟器；统一密码不具备真实账户系统的安全强度，请勿用于真实资金或敏感信息。

## 功能

- 初始奖池 5000 万元；每次投注金额加入共享奖池
- 每注独立选号，支持 1、2、3、5、10 注
- 支持 1、2、5、10 倍和最高 10 元加注
- 开奖时共享奖池扣除所有玩家中奖奖金
- 游戏时间每满 15 分钟获得 50 元

## 账号与批量投注

- 每次打开网页都会先创建一个新的临时账号；不会自动恢复上次账号。
- 在页面底部勾选“关闭网页后保留此账号和全部记录”，关闭页面后账号才会保留，之后可通过右上角登录继续游戏。
- 未勾选时，关闭或刷新网页会销毁当前账号；已经投入奖池的投注金额不会退回，奖池金额也不会因为账号销毁而变化。
- 选择投注注数后可以点击“一键随机全部投注”，为每一注分别生成号码。也可以在“自定义注数”中输入 1—100。
- 游戏记录区域固定高度，记录较多时在区域内滚动查看。
