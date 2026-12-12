# Update all plugins（@weipc2026/plugin-update-all）

在 DSH 插件管理页顶部的「添加插件」下拉菜单中增加一项「一键更新全部插件」。点击后自动检查已安装的 registry 来源插件，列出有新版本的项并顺序更新，逐个显示成功或失败；不再占用独立 tab。

## 安装

在 DSH 插件管理器里点击「添加插件」，输入本包名：

```
@weipc2026/plugin-update-all
```

或使用命令行：

```
dsh plugin install @weipc2026/plugin-update-all
```

安装后重启 DSH，在插件页点击「添加插件」即可看到「一键更新全部插件」。

## 实现

- 浏览器半边（client.js）向 `plugins.add.actions` 插槽注入菜单项，向 `shell.overlay` 注入进度浮层，界面文案走客户端 locale 服务（zh/en）。
- 通过 `dsh-plugin-manager` 的 Remote 通道驱动：listBundles → listVersions → updateBundle，与插件页自身的更新通道一致，无重复实现。
- 候选版本规则与插件页一致：声明 bundle、兼容当前 DSH 版本、非废弃、非预发布，且高于已安装版本。
- 更新按顺序逐个执行；每个包的成功判定依据 Host 返回的 `application` 字段（applied / restart-required / overridden 视为成功），单个失败不影响其他包。
- 仅覆盖注册表（registry）来源；Git 类型更新仍走插件页原有的发现入口。
- 每步操作均带超时与错误隔离；早期失败也会在浮层中给出明确提示。

## 文件

- package.json — bundle 声明（patch + web 客户端注入）
- cordis.patch.yml — 向 profile 插入本插件行
- index.js — Host 半边（无 Host 侧服务）
- client.js — 浏览器半边（ModuleLoader 形态，无需构建）
- locale/en.json、locale/zh.json — 管理页标题与说明
- icon.svg — 管理页图标
- docs/DETAIL.md、docs/DETAIL.zh.md、docs/preview.svg — 详情页文档
