const guide = document.createElement('dialog');
guide.className = 'usage-guide';
guide.setAttribute('aria-labelledby', 'usage-title');
guide.innerHTML = `
  <header><h2 id="usage-title">How to use this tool</h2><button class="button secondary" type="button" autofocus>Close</button></header>
  <div class="guide-body">
    <h3>Start a tree</h3><ul>
      <li>Open the editor in a desktop browser with at least 1024 × 600 pixels of viewing space. You can start straight away without an account.</li>
      <li>Choose <b>Add myself</b> to enter the starting person, or <b>Open a tree</b> for a JSON backup or GEDCOM file. <b>Explore an example</b> opens a fictional tree you can edit temporarily.</li>
      <li>For dates, enter a year from 1000 to 2027. Add a two-digit month to unlock the day field. The app resizes portraits to 64 × 64 pixels and includes them in your full JSON backup.</li>
    </ul>
    <h3>Build and edit relationships</h3><ul>
      <li>Select a card to edit details or add a parent, sibling, spouse or child. If the relative already has a card, choose <b>Link a person already in the tree</b>.</li>
      <li>Each person can have up to six different spouses. Each marriage has its own line, even if the same couple remarries. Select the line to edit the status, dates or duration, or to add a child.</li>
      <li>Select the marriage line to set a number for each spouse. One person’s first marriage may be the other’s second. Filtered views keep the full tree’s numbers.</li>
      <li>If a parent has one marriage, children normally appear under it, even if you add the marriage later. With several marriages, choose one. You can also link a child to one parent only. To change this, select the child and choose <b>Edit parent link</b>.</li>
      <li>Use <b>Manage links</b> to remove a relationship. Both people stay in the tree. Removing one parent link keeps the other. Before removing a marriage, move or unlink its children.</li>
    </ul>
    <h3>Explore the chart</h3><ul>
      <li>Drag the background to move around, zoom in or search by name. Choose <b>Full tree</b> to return to the whole chart.</li>
      <li>Select a person and choose <b>Focus</b> to see their ancestors, descendants and siblings, plus spouses. Turn on <b>Highlight Direct Relations</b> to mark the direct line and siblings in gold.</li>
      <li>Select an ancestor and choose <b>Male line</b> to follow sons through generations and see spouses alongside them. Daughters appear as grey, name-only cards. Their branches stop there. Children with unspecified gender are hidden.</li>
      <li>Choose <b>Trace Relationship</b> and select two people. Show just the path between them or include siblings and spouses too.</li>
      <li><b>Living Only</b> dims people marked deceased or whose status is unknown. They stay in the chart. Your browser remembers this switch and <b>Highlight Direct Relations</b> across visits.</li>
    </ul>
    <h3>Save and continue</h3><ul>
      <li><b>Remember family tree data on this device</b> starts on. After editing, look for <b>Your family tree is saved on this device</b>. On your next visit select <b>Continue building your family tree</b>.</li>
      <li>One tree is remembered per browser profile at this address. Anyone using that profile can open it. Turning saving off lets you download a backup before removing the device copy. You can keep working in the tab.</li>
      <li>Family records stay in your browser. The website counts page and editor loads without identifying visitors. Clearing site data or ending private browsing can erase your save. Keep a full backup for recovery or switching devices.</li>
    </ul>
    <h3>Export or print</h3><ul>
      <li>For a complete, editable copy, open <b>Export…</b> and choose <b>Download full backup</b>. This recommended JSON backup preserves all recorded details and their order.</li>
      <li><b>Export current view</b> saves only the people and links in the displayed chart as JSON. In <b>Male line</b>, name-only daughter cards retain just names and gender.</li>
      <li>Use <b>Export full genealogy</b> to share a GEDCOM file with other genealogy apps. GEDCOM may omit or change details. Keep the original file when importing, as the visualiser reads only some GEDCOM records.</li>
      <li>Choose <b>Export current chart</b> for PNG or SVG, or <b>Print / Save as PDF</b> to share the displayed chart.</li>
    </ul>
  </div>`;
document.body.append(guide);
for (const button of document.querySelectorAll('[data-guide]')) {
  button.addEventListener('click', () => guide.showModal());
}
guide.querySelector('button').onclick = () => guide.close();
