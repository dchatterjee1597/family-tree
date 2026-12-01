# Family Tree Visualiser v1.3

Build a family tree, explore connections across generations, and export an editable backup or a printable chart. The visualiser runs in a desktop browser and keeps family records on the visitor’s device.

![The fictional Morgan family across four generations in the Family Tree Visualiser](docs/example-tree.png)

## Use the website

[Open Family Tree Visualiser v1.3](https://family-tree-visualiser.dchatterjee1597.workers.dev)

Enter a username and select **Request access**. Return in the same browser to check approval. Once approved, you can use the editor on future visits. A new browser or device needs its own request. **How to use this tool** opens the guide on both the public landing page and the editor ribbon.

1. Choose **Add myself** or **Open a tree**. To try the controls first, choose **Explore an example**.
2. Select a person and add a relative. Use **Focus**, **Male line** or **Trace Relationship** to explore a particular connection.
3. **Remember family tree data on this device** starts on. Check for **Your family tree is saved on this device** after each edit. On your next visit choose **Continue building your family tree**.
4. Under **Export…**, download a full JSON backup for safekeeping, choose GEDCOM for genealogy software, or export PNG, SVG or PDF for sharing.

The editor needs a desktop window of at least **1024 × 600**. The access page and guide also work on phones.

## Run on Windows

Open PowerShell in the extracted `family-tree` folder and run this command.

```powershell
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) and keep the terminal running while you use the app. Press Ctrl+C in the terminal to stop it. If the port is busy, set `$env:FAMILY_TREE_PORT = '4174'` before starting and open the address printed in the terminal.

The local editor needs Node.js 22 or newer and runs without installing packages or requesting access. Use the same browser and local address for each visit. The local server serves only application files.

## Build your tree

1. Choose **Add myself** to enter the starting person. **Explore an example** opens a fictional tree with four generations. Edits to the example are temporary.
2. Select a card and add a parent, sibling, spouse or child. Use **Link a person already in the tree** when their record already exists.
3. Record up to six distinct spouses per person, including former spouses. Each marriage has its own connector, even when the same partners remarry. Select it to edit dates, status, duration, marriage numbers, or add a child. Marriage numbers are specific to each partner. Explicit numbers take priority, followed by dates and original entry order. Several marriages can be current.
4. Enter a given name or a nickname. **Add another nickname** allows up to three. Enter a four-digit year from 1000 through 2027, then optionally a two-digit month and day. Death fields are enabled for deceased people. Older historical dates can be kept, cleared or replaced. Add a JPEG, PNG or WebP portrait to store a 64 × 64 thumbnail in the full JSON backup.
5. Set **Sibling order** on each sibling, using 1 for the eldest. Within a group, numbered households appear first, reading left to right in one continuous sibling group. Spouses stay together.
6. Select a card and click **Focus** to show that person, their direct ancestors and descendants, their own siblings, and the spouses of those relatives. Turn on **Highlight Direct Relations** to add gold borders and connectors to the direct line and siblings, mute spouse-only cards and mark the focus person with a double outline.
7. Large sibling groups stay together with their spouses. Cousin groups use separate horizontal space, with a shallow vertical offset for neighbouring large groups. Use the zoom controls and drag to explore.

**Living Only** grays out cards for people marked deceased or whose life status is unknown in every view. All cards and connections stay in place. Both switches start off, and the browser remembers your choices across reloads. Chart exports and prints use the active settings.

Select an ancestor and click **Male line** to follow recorded sons through successive generations. The ancestor and those sons have outlined cards. Their recorded spouses appear alongside them. Daughters appear as grey, name-only cards, where traversal stops. Children with unspecified gender stay outside the view until their gender is recorded. Image exports and printing use the same cards and connections.

Choose **Trace Relationship** in the viewing ribbon and select two people. **Intermediate Nodes Only** shows the endpoints and everyone on the shortest recorded path between them. **Show Siblings and Spouses too** adds immediate siblings and spouses of the people between those endpoints. Image exports and printing include the ordered relationship readout beneath the diagram.

## Open a file and keep your work

Choose **Open a tree** on the opening screen or in the Export menu. Open a JSON backup, the unchanged data/family-tree.json from an older installation, or a GEDCOM file. The app checks the file before offering to replace the current tab. Older JSON schemas upgrade in memory.

GEDCOM import reads 5.5, 5.5.1 and 7.0 text files in UTF-8 or BOM-marked UTF-16. It supports individuals, the primary name, nicknames, notes, sex/gender, birth/death, parent families and sibling associations. Child order supplies ordinal ranks. The visualiser represents two-parent families as married pairs. Keep the original for additional events, media, source records and alternate names. Incompatible relationships are rejected before replacement.

The app remembers one active tree in IndexedDB, the browser’s database for this website. Clearing site data, changing browser profiles or closing a private browsing session can make that copy unavailable. Anyone using the same browser profile can resume its tree. Keep full JSON backups, especially before changing devices or replacing a tree.

Turn **Remember family tree data on this device** off to remove the device copy after confirmation. You can download a backup first, and the tree stays open for editing in the current tab. With saving off or unavailable, export before leaving. If two tabs edit the same save, the stale tab offers a backup and asks you to reload.

- **Export... → Download full backup** saves the full tree in JSON.
- **Export... → Export current view** saves a restorable JSON file with the people and connections in the active diagram, including gray cards and people outside the current zoomed viewport. It includes profiles and notes for ordinary cards. Name-only daughter cards in Male Line retain their displayed name and female designation. If the diagram excludes the starting person, the focus person or first trace endpoint becomes the starting person in the file. **Open a tree** replaces the open tree with the contents of the chosen JSON file.
- **Export... → Export full genealogy** writes the whole tree as a GEDCOM 7 file.
- **Export... → Export current chart** exports the active diagram on white or charcoal. PNG offers 4×, 2× and 1× where each dimension fits within 32,767 pixels and the total fits within 64 megapixels. SVG and print use vector graphics and remain available for larger charts.
- **Export... → Print / Save as PDF** fits the diagram to one landscape sheet and centers it within the print margins. The print dialog determines the paper size.

## Development

Run `npm test` to check relationship rules, generation placement, file interchange and the loopback-only static server. The hosted site also has a browser suite covering access and saving. See the [hosting and administration guide](docs/hosting.md) for setup, release and visitor approval.
