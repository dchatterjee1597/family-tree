const guide = document.createElement('dialog');
guide.className = 'usage-guide';
guide.setAttribute('aria-labelledby', 'usage-title');
guide.innerHTML = `
  <header><h2 id="usage-title">How to use this tool</h2><button class="button secondary" type="button" autofocus>Close</button></header>
  <div class="guide-body">
    <h3>Request access</h3><ul>
      <li>On the hosted website, enter a username once. Revisit the same address in the same browser to check for approval. Once approved, you can open the editor on each visit.</li>
      <li>Use a desktop browser with a window at least 1024 × 600 pixels. A different browser, device or cleared access cookie needs its own approval.</li>
    </ul>
    <h3>Start a tree</h3><ul>
      <li>Choose <b>Add myself</b> to enter the starting person, or <b>Open a tree</b> for a JSON backup or GEDCOM file. <b>Explore an example</b> opens a fictional tree you can edit temporarily.</li>
      <li>Select a person’s card to edit their details or add a parent, sibling, spouse or child. Choose <b>Link a person already in the tree</b> when their card already exists.</li>
      <li>Enter a four-digit year from 1000 through 2027. Add a two-digit month to unlock the day field. A portrait is resized to 64 × 64 pixels and included in your full JSON backup.</li>
    </ul>
    <h3>Explore relationships</h3><ul>
      <li>A person can have up to six distinct spouses. Each marriage has its own connector and status, including repeat marriages between the same people. Select a connector to edit its dates, duration, or marriage numbers, or to add a child there.</li>
      <li>Children normally attach to the only marriage, including when it is added later. Choose a single parent to keep a separate branch. With several marriages, select the child’s marriage. Use <b>Edit parent link</b> to change an existing placement.</li>
      <li>Drag to pan, zoom to see details, or search by name. <b>Full tree</b> restores the whole chart.</li>
      <li>Select a person for <b>Focus</b> or <b>Male line</b>. <b>Trace Relationship</b> shows the link between two people. <b>Living Only</b> dims deceased and unknown-status cards.</li>
    </ul>
    <h3>Save and continue</h3><ul>
      <li><b>Remember family tree data on this device</b> starts on. After editing, look for <b>Your family tree is saved on this device</b>. On your next visit select <b>Continue building your family tree</b>.</li>
      <li>One tree is remembered per browser profile at this address. Anyone using that profile can open it. Turning saving off lets you download a backup before removing the device copy. You can keep working in the tab.</li>
      <li>Family records stay in your browser. Clearing site data or ending private browsing can erase the save. Keep a full backup for recovery or switching devices.</li>
    </ul>
    <h3>Export or print</h3><ul>
      <li>In <b>Export…</b>, choose <b>Download full backup</b> for an editable JSON copy. <b>Export current view</b> saves just the people and links in that diagram.</li>
      <li>Choose <b>Export full genealogy</b> for GEDCOM interchange. Keep the original file when importing GEDCOM because the visualiser supports a subset of its records.</li>
      <li>Choose <b>Export current chart</b> for PNG or SVG, or <b>Print / Save as PDF</b> to share the displayed chart.</li>
    </ul>
  </div>`;
document.body.append(guide);
for (const button of document.querySelectorAll('[data-guide]')) {
  button.addEventListener('click', () => guide.showModal());
}
guide.querySelector('button').onclick = () => guide.close();
