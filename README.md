# Family Tree Visualiser v1.3

Build a family tree, explore connections across generations, and export an editable backup or a printable chart. The visualiser runs in a desktop browser and keeps family records on the visitor’s device.

![The fictional Morgan family across four generations in the Family Tree Visualiser](docs/example-tree.png)

## Use the website

[Open Family Tree Visualiser v1.3](https://family-tree-visualiser.dcprojects.workers.dev)

This version opens directly in a desktop browser with at least **1024 × 600 pixels** of viewing space. No account or sign-in is needed. Choose **How to use this tool** in the editor ribbon for a quick guide. On phones, tablets and smaller windows, you can read the guide while the editor remains unavailable.

**Returning visitors** — The website address has changed. Browser saves stay with the address where you created them. To resume a tree from the previous site, choose **Open a tree** and select your full JSON backup.

1. Choose **Add myself** or **Open a tree**. To try the controls first, choose **Explore an example**.
2. Select a person and add a relative. Use **Focus**, **Male line** or **Trace Relationship** to explore a particular connection.
3. **Remember family tree data on this device** starts on. Check for **Your family tree is saved on this device** after each edit. On your next visit choose **Continue building your family tree**.
4. Under **Export…**, download a full JSON backup for safekeeping, choose GEDCOM for genealogy software, or export PNG, SVG or PDF for sharing.

The hosted site counts page and editor loads. Only the administrator can see these totals. The counters contain no visitor identifiers or family records. Opening the site on another device gives you a separate workspace. To move your tree, download a full JSON backup and open it on the other device.

## Run on Windows

Open PowerShell in the extracted `family-tree` folder and run this command.

```powershell
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) and keep the terminal running while you use the app. Press Ctrl+C in the terminal to stop it. If the port is busy, set `$env:FAMILY_TREE_PORT = '4174'` before starting and open the address printed in the terminal.

The local editor needs Node.js 22 or newer and runs without installing packages. It has no usage counters or admin console. Use the same browser and local address for each visit. The local server serves only application files.

## Build your tree

1. Choose **Add myself** to enter the starting person. **Explore an example** opens a fictional tree with four generations. Edits to the example are temporary.
2. Select a card and add a parent, sibling, spouse or child. Use **Link a person already in the tree** when their record already exists.
3. Record up to six distinct spouses per person, including former spouses. Each marriage has its own connector, even when the same partners remarry. Select it to edit dates, status, duration, marriage numbers, or add a child. Marriage numbers are specific to each partner. Explicit numbers take priority, followed by dates and original entry order. Several marriages can be current. Filtered charts keep the marriage numbers from the full tree.
4. Enter a given name or a nickname. **Add another nickname** allows up to three. Enter a four-digit year from 1000 through 2027, then optionally a two-digit month and day. Death fields are enabled for deceased people. Older historical dates can be kept, cleared or replaced. Add a JPEG, PNG or WebP portrait to store a 64 × 64 thumbnail in the full JSON backup.
5. Set **Sibling order** on each sibling, using 1 for the eldest. Within a group, numbered households appear first, reading left to right in one continuous sibling group. Spouses stay together.
6. A child normally appears under a parent’s only marriage, even if you add the marriage later. If there are several, select one or choose a single parent. Select the child and choose **Edit parent link** to change the placement.
7. Choose **Manage links** to remove a relationship while keeping both people. Removing one parent link preserves the other. Move or unlink children before removing their parents’ marriage.

## Explore the chart

Select a card and click **Focus** to show that person, their direct ancestors and descendants, their own siblings, and the spouses of those relatives. Turn on **Highlight Direct Relations** to add gold borders and connectors to the direct line and siblings, mute spouse-only cards and mark the focus person with a double outline.

Large sibling groups stay together with their spouses. Cousin groups use separate horizontal space, with a shallow vertical offset for neighbouring large groups. Use the zoom controls and drag to explore. Choose **Full tree** to return to the whole chart.

**Living Only** greys out cards for people marked deceased or whose life status is unknown in every view. All cards and connections stay in place. Both switches start off, and the browser remembers your choices across reloads. Chart exports and prints use the active settings.

Select an ancestor and click **Male line** to follow recorded sons through successive generations. The ancestor and those sons have outlined cards. Their recorded spouses appear alongside them. Daughters appear as grey, name-only cards, where traversal stops. Children with unspecified gender stay outside the view until their gender is recorded. Image exports and printing use the same cards and connections.

Choose **Trace Relationship** in the viewing ribbon and select two people. **Intermediate Nodes Only** shows the endpoints and everyone on the shortest recorded path between them. **Show Siblings and Spouses too** adds immediate siblings and spouses of the people between those endpoints. Image exports and printing include the ordered relationship readout beneath the diagram.

## Open a file and keep your work

Choose **Open a tree** on the opening screen or in the Export menu. Open a JSON backup, the unchanged data/family-tree.json from an older installation, or a GEDCOM file. The app checks the file before offering to replace the current tab. Older JSON schemas upgrade in memory.

GEDCOM import reads 5.5, 5.5.1 and 7.0 text files in UTF-8 or BOM-marked UTF-16. It supports individuals, the primary name, nicknames, notes, sex/gender, birth/death, parent families and sibling associations. Child order supplies ordinal ranks. The visualiser represents two-parent families as married pairs. Keep the original for additional events, media, source records and alternate names. Incompatible relationships are rejected before replacement.

The app remembers one active tree in IndexedDB, the browser’s database for this website. Clearing site data, changing browser profiles or closing a private browsing session can make that copy unavailable. Anyone using the same browser profile can resume its tree. Keep full JSON backups, especially before changing devices or replacing a tree.

Turn **Remember family tree data on this device** off to remove the device copy after confirmation. You can download a backup first, and the tree stays open for editing in the current tab. With saving off or unavailable, export before leaving. If two tabs edit the same save, the stale tab offers a backup and asks you to reload.

- **Export... → Download full backup** saves the full tree in JSON. This is the recommended backup for preserving every field and its order.
- **Export... → Export current view** saves a restorable JSON file with the people and connections in the active diagram, including grey cards and people outside the current zoomed viewport. It includes profiles and notes for ordinary cards. Name-only daughter cards in **Male line** retain their displayed name and female designation. If the diagram excludes the starting person, the focus person or first trace endpoint becomes the starting person in the file. **Open a tree** replaces the open tree with the contents of the chosen JSON file.
- **Export... → Export full genealogy** writes the whole tree as a GEDCOM 7 file. GEDCOM can omit or change details, so keep a full JSON backup too.
- **Export... → Export current chart** exports the active diagram on white or charcoal. PNG offers 4×, 2× and 1× where each dimension fits within 32,767 pixels and the total fits within 64 megapixels. SVG and print use vector graphics and remain available for larger charts.
- **Export... → Print / Save as PDF** fits the diagram to one landscape sheet and centers it within the print margins. The print dialog determines the paper size.

## Development

Run `npm test` for the core tests. After installing the development dependencies and a browser, run `npm run test:editor` for editing workflows and `npm run test:hosted` for the public editor, desktop restriction, browser saves and admin console.

See the [hosting and administration guide](docs/hosting.md) for local setup, the private `/admin` statistics page and release checks.
