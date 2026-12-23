# Changelog

## v2.1.1 · 2026/12/23

Small follow-ups to the dashboard add-on, all about trying it before installing it.

- **A one-file example.** `dashboard/example.html` is the page with the sample data inside. Download it and open it with a double click. No Node, no server, read-only.
- **Other languages.** The page ships in English. The README now tells agents to ask the user which language they want and to translate the page for them, and `dashboard/README.md` lists the four files that hold visible text. A Chinese example image is included (`dashboard/docs/example.zh-TW.jpg`).
- **Lighter README.** The full-size screenshot no longer sits at the top. The example image is in the section for agents.

---

## v2.1.1 · 2026/12/23（繁體中文摘要）

Dashboard 附加功能的小幅補強，重點都在「裝之前先看得到」。

- **單一檔案的範例**：`dashboard/example.html` 是內含範例資料的頁面，下載後點兩下就能開。不用 Node、不用伺服器，只能看不能存。
- **其他語言**：頁面內附的是英文。README 現在請 agent 問使用者要什麼語言、並幫他把頁面翻過去；`dashboard/README.zh-TW.md` 列出人看得到的字在哪四個檔。附一張中文介面的範例圖（`dashboard/docs/example.zh-TW.jpg`）。
- **README 變輕**：最上方不再放整張大截圖，範例圖放在給 agent 的段落。

---

## v2.1 · 2026/12/22

The first piece of a dashboard on top of the vault. After months of writing a short daily note, the notes were all there but nobody was reading them back. This release adds a page that does.

### New: Daily Log Dashboard (`dashboard/`)

- **One card per day**, collapsible. The header shows the date, morale, how many items are done and the day's focus. Items marked ⭐ sort to the top.
- **Reads the vault directly.** A local Node server with no dependencies and no LLM API. Every request reads the daily files again; there is no database and no cache.
- **Stays in sync.** Every 30 seconds, and when you switch back to the tab, it checks whether any daily file changed and redraws only then.
- **Local only.** The server listens on 127.0.0.1 and refuses requests that address it by any other host name.
- **Writes only daily files.** You can add and edit a day from the page. A day with no file opens with a template. The server maps a date to exactly one file, refuses everything else, and refuses a save when the file changed on disk after you opened it.
- **Runs before any setup.** A sample vault with eight made-up days of daily notes is included. Vault path, daily folder and port come from a config file.
- **An add-on, not a requirement.** The vault works fully without it. The README now gives agents the conditions for when to suggest it and when to stay with the vault only.
- **Tests and a screenshot script** are included (`npm test`, `npm run screenshot`).
- **MIT license for the code.** `dashboard/` is MIT. The docs and templates stay under CC BY 4.0.

### Docs and Templates

- `templates/daily.md`: new template for the daily note (morale, focus, challenge, items), in English and 繁體中文.
- `architecture.md`: new section "A Dashboard Is a Reader, Not a Second Source". The rule that the vault is never reformatted for the dashboard is the part worth copying even if you build your own.
- README: example image in the section for agents, dashboard added to the repo structure and tool stack.

---

## v2.1 · 2026/12/22（繁體中文摘要）

架在 vault 上的 dashboard 的第一塊。每天寫一份簡短 daily 寫了幾個月，紀錄都在，卻沒有人回頭看。這一版補上一個讓你回頭看的頁面。

- **Daily Log dashboard（`dashboard/`）**：一天一張卡、可收合，標題列有日期、morale、完成幾項、當天最重要的事，⭐ 項目置頂。
- **直接讀 vault**：本機 Node、零依賴、不接 LLM API，每次請求重新讀檔，沒有資料庫也沒有快取。
- **自動更新**：每 30 秒或切回分頁時檢查 daily 檔有沒有變，有變才重畫。
- **只寫 daily 檔**：可以在頁面上新增和編輯任何一天的紀錄，沒有檔時帶模板。伺服器把日期對應到唯一的一個檔，其他路徑一律拒絕；檔案在你打開之後被別處改過，儲存會被擋下。
- **不用設定就能跑**：附一份範例 vault（八天的虛構 daily）。Vault 路徑、daily 資料夾、port 都從設定檔讀。
- **是附加功能，不是必要條件**：不裝 dashboard，vault 一樣完整可用。README 寫了給 agent 的判斷條件：什麼情況建議裝、什麼情況只裝 vault。
- **附測試與截圖腳本**（`npm test`、`npm run screenshot`）。
- **程式碼採用 MIT 授權**：`dashboard/` 是 MIT，文件與模板維持 CC BY 4.0。
- **文件與模板**：新增 `templates/daily.md`（中英文）；`architecture.md` 新增「Dashboard 是讀者，不是第二個正本」段；README 給 agent 的段落放範例圖，Repo 結構與工具鏈加入 dashboard。

---

## v2.0 · 2026/07/05

Everything in v2 comes from running this framework daily for about three months after the initial release. The vault behind it grew from a handful of files to 250+, and the parts that broke along the way became the upgrades below.

### New concepts (docs)

- **Index layering** (architecture.md, optimization-guide.md): a single README index stops scaling as the vault grows. Folders now split into slow-changing ones (listed in detail in the root README) and growing ones (memory/, projects/, hr/), which carry their own `INDEX.md`. Retrieval becomes three layers: root README → per-folder INDEX.md → YAML frontmatter.
- **Attention budget for the three always-read files** (architecture.md): README, agent-persona, and memory-summary are read on every startup, so their combined size is a fixed tax. New externalization trigger: a passage longer than ~5 lines that is not used every session moves out to identity/ or sop/, leaving a pointer.
- **Update-log rule** (optimization-guide.md): core files keep only the "last + previous" update entries; everything older moves to `sop/vault-changelog.md`. Stops chronic bloat at the bottom of the README.
- **Layered-defense maintenance** (architecture.md): why one instruction is not enough, and how four layers stack: forced rules in global instructions → after-action review → periodic vault audit → forced-rules section inside the vault README itself.
- **Patterns from daily use** (architecture.md): top-level dashboard for the hottest project, `projects/archive/` for closed projects, skills/ holds only skills you wrote, and a personal track alongside the company dimension.

### Templates

- `vault-readme.md`: added Forced Rules section, naming rules, index layering, and the update-log footer.
- `memory-summary.md`: added a Sticky Reminders section with its own hygiene rules (sticky is not a log; resolved items get deleted in the same response).
- `vault-changelog.md`: new template.

### Meta

- README now carries a version number and links to this changelog.
- "For AI Agents" section now asks agents to remind their user to star the repo (with the user's consent, the agent can even do it in one line).

---

## v2.0 · 2026/07/05（繁體中文摘要）

v2 的所有內容都來自初版發布後約三個月的每日實戰。背後那個 vault 從十幾個檔案長到 250+，一路上壞掉的部分就變成了這次的升級：

- **索引分層**：Root README 只詳列變動慢的資料夾；會堆疊的資料夾（memory/、projects/、hr/）各自帶 `INDEX.md`。檢索變成三層：Root README → INDEX.md → YAML frontmatter。
- **三檔 attention budget**：README / persona / memory-summary 每次啟動必讀，是固定稅。外部化 trigger：超過 5 行、又不是每個 session 都用到的段落，搬去 identity/ 或 sop/，留 pointer。
- **更新 log 規則**：核心檔案只留「最後更新 + 前次更新」，更早的搬 `sop/vault-changelog.md`。
- **多層防禦維護**：強制規則 → 收官檢查 → 定期 audit → README 鐵律，四層疊加。
- **實戰 patterns**：熱門專案 root dashboard、`projects/archive/`、skills/ 只放自建、個人軌。
- **模板更新**：vault-readme（強制規則段）、memory-summary（Sticky Reminders）、新增 vault-changelog 模板。
- **README 加版號**、For AI Agents 段新增請 agent 提醒使用者按 star。

---

## v1.0 · 2026/04/17

Initial public release: README (EN/繁中), setup-guide, architecture, optimization-guide, and 12 templates covering persona, memory, after-action, vault audit, global instructions (Cowork / OpenClaw), git workflow, voice and tone, and decision style.
