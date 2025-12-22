# Chrome Web Store 重新提交审核指南

## 📋 重新提交前的检查清单

### ✅ 1. 版本号已更新
- 当前版本：`0.1.1`（已从 `0.1.0` 更新）
- Chrome Web Store 要求每次提交必须使用新的版本号

### ✅ 2. 权限修复已完成
- ✅ 已移除未使用的 `scripting` 权限
- ✅ 已添加 `content_scripts` 声明（替代动态注入）
- ✅ 已更新所有相关文档

### ✅ 3. 代码更改验证
- ✅ `manifest.json` - 移除 `scripting` 权限，添加 `content_scripts`
- ✅ `background.js` - 移除动态注入代码
- ✅ 文档已更新（PRIVACY.md, PRIVACY_STORE.md, README.md）

---

## 🚀 重新提交步骤

### 步骤 1: 准备扩展包

1. **确保所有文件都已保存**
   ```bash
   # 检查当前目录
   cd /Users/xiaod/Projects/PoC/browser-extensions/chrome/pagesage-ai
   ```

2. **创建 ZIP 压缩包**
   - 在 macOS 上：
     ```bash
     # 排除不需要的文件
     zip -r pagesage-ai-v0.1.1.zip . \
       -x "*.git*" \
       -x "*.DS_Store" \
       -x "*.md" \
       -x "SUBMISSION_GUIDE.md" \
       -x "node_modules/*" \
       -x ".vscode/*"
     ```
   
   - 或者手动操作：
     1. 选择所有扩展文件（不包括 `.git`, `node_modules`, `.DS_Store` 等）
     2. 右键点击 → "压缩"
     3. 重命名为 `pagesage-ai-v0.1.1.zip`

3. **验证 ZIP 文件内容**
   - 确保包含：
     - `manifest.json`
     - `background.js`
     - `contentScript.js`
     - `options.html`, `options.js`
     - `history.html`, `history.js`
     - `overlay.html`, `overlay.css`
     - `styles.css`
     - `icons/` 目录
     - 其他必要的文件

### 步骤 2: 登录 Chrome Web Store 开发者控制台

1. 访问：https://chrome.google.com/webstore/devconsole
2. 使用您的 Google 开发者账号登录
3. 找到您的扩展 "PageSage AI Reader"

### 步骤 3: 上传新版本

1. **点击扩展卡片进入详情页**

2. **点击 "上传新程序包" 或 "Upload new package" 按钮**

3. **选择 ZIP 文件**
   - 选择刚才创建的 `pagesage-ai-v0.1.1.zip`
   - 等待上传完成

### 步骤 4: 填写更新说明

在提交表单中填写：

**版本说明（What's new in this version）：**
```
修复权限违规问题：
- 移除了未使用的 scripting 权限
- 改用 manifest.json 中的 content_scripts 声明自动注入内容脚本
- 优化了代码结构，提高了扩展的合规性

此更新修复了 Chrome Web Store 审核反馈的权限使用问题，功能保持不变。
```

**或者更简洁的版本：**
```
修复权限合规性问题：移除未使用的 scripting 权限，改用标准的 content_scripts 声明。功能保持不变。
```

### 步骤 5: 检查隐私政策

1. **确保隐私政策 URL 已更新**
   - 如果您的隐私政策托管在 GitHub Pages 或其他地方，确保 URL 可访问
   - 或者使用 `PRIVACY_STORE.md` 的内容直接粘贴到 Chrome Web Store 的隐私政策字段

2. **隐私政策要点**（如果需要在商店中填写）：
   - 说明已移除 `scripting` 权限
   - Content scripts 现在通过 manifest 自动注入
   - 数据使用方式未改变

### 步骤 6: 提交审核

1. **检查所有必填字段**
   - ✅ 版本号
   - ✅ 更新说明
   - ✅ 隐私政策
   - ✅ 截图（如果有）

2. **点击 "提交审核" 或 "Submit for review"**

3. **等待审核**
   - 通常需要 1-3 个工作日
   - 您会收到邮件通知审核结果

---

## 📝 审核回复模板（如果需要）

如果审核团队询问修复情况，您可以回复：

```
感谢您的审核反馈。我已经修复了权限违规问题：

1. 移除了未使用的 scripting 权限
2. 在 manifest.json 中添加了 content_scripts 声明，使内容脚本自动注入
3. 移除了 background.js 中的动态注入代码（chrome.scripting.executeScript）
4. 更新了所有相关文档

现在扩展只请求实际使用的权限，符合 Chrome Web Store 的权限政策要求。
功能保持不变，用户体验不受影响。

请重新审核，谢谢！
```

---

## ⚠️ 常见问题

### Q: 如果审核再次被拒怎么办？
A: 
- 仔细阅读拒绝原因
- 检查是否还有其他未使用的权限
- 确保所有权限都有明确的使用理由

### Q: 版本号格式要求？
A: 
- 使用语义化版本号（如 0.1.1, 0.1.2）
- 每次提交必须递增
- 格式：主版本号.次版本号.修订号

### Q: ZIP 文件大小限制？
A: 
- 单个文件最大 10MB
- ZIP 包最大 10MB（解压后）
- 如果超过，需要优化资源文件

### Q: 审核需要多长时间？
A: 
- 通常 1-3 个工作日
- 首次提交可能更长
- 修复后的重新提交通常较快

---

## 🔍 提交前最终检查

- [ ] 版本号已更新（0.1.1）
- [ ] manifest.json 中已移除 `scripting` 权限
- [ ] manifest.json 中已添加 `content_scripts`
- [ ] background.js 中已移除 `chrome.scripting` 调用
- [ ] ZIP 文件已创建且包含所有必要文件
- [ ] 更新说明已准备好
- [ ] 隐私政策已更新或可访问

---

**祝您审核顺利！** 🎉

