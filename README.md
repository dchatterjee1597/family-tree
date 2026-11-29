# Family Tree

A private browser app for building a family tree from one starting person. It runs on your computer with Node.js 22 or newer and has no dependencies to install.

## Run on Windows

Open PowerShell in the extracted `family-tree` folder and run this command.

```powershell
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) and keep the terminal running while you use the app. Press Ctrl+C in the terminal to stop it. If the port is busy, set `$env:FAMILY_TREE_PORT = '4174'` before starting and open the address printed in the terminal.

## Build your tree

1. Choose **Add myself** to enter the starting person. **Explore an example** opens a fictional tree with four generations. Edits to the example are temporary.
2. Select a card and add a parent, sibling, spouse or child. Use **Link a person already in the tree** when their record already exists.
3. Add both parents to a person to place them under their parents’ marriage. Adding a second parent applies to that person. For each sibling whose second parent you know, add that parent from their card or add them as a child of the marriage when you first create their record.
4. When adding a child to someone whose spouse is already recorded, choose the marriage the child belongs to. A child with one known parent can be attached directly to that parent. If you later add the other parent from the child’s card, the child moves under the marriage connector.
5. Drag the canvas or use its scrollbars to pan. The percentage button fits the chart to the window. Use **Focus branch** to limit the view to a person’s close family, direct ancestors and descendants, or **Trace relationship** to highlight the shortest recorded path between two people.

Person cards show living, deceased or unknown status. Set **Gender** in the person editor to give a card a blue tint for Male or a mauve tint for Female. Unspecified cards stay neutral. You can enter up to three nicknames. The first appears on the card, all appear in the details panel, and you can search by any of them.

Birth and death dates and source notes are optional. Dates can be approximate or written as you know them. Each person can be a child in one recorded parental family. A person can belong to multiple marriages.

## Update an existing installation

Keep `data/family-tree.json` in place when applying updates to the source. Stop the running app with Ctrl+C, apply the update, start it again with `npm start`, and reload the browser tab. Trees and backups from the original version open automatically with gender unspecified and no nicknames. The app writes the updated file format the next time you save a change.

## Keep a copy

The app saves changes in `data/family-tree.json` in the project folder. Git ignores this directory so your family records stay separate from the app source.

- **Files → Download backup** saves the full tree in JSON. **Restore a backup** can load it on another copy of the app.
- **Files → Export genealogy** writes a GEDCOM 7 file for exchange with compatible genealogy software.
- **Files → Export current chart** saves a scalable SVG of the full tree or the current focused branch.
- **Files → Print or save as PDF** opens your browser’s print dialog. For large trees, select a branch for a more readable page.

## Development

Run `npm test` to check relationship rules, generation placement, exports and local persistence. The server binds to the loopback interface. To test with a separate data file, set `FAMILY_TREE_DATA` to an absolute path before starting.
