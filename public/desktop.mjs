const viewport = matchMedia('(min-width: 1024px) and (min-height: 600px)');
const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile|IEMobile|Opera Mini/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function checkDesktop() {
  const allowed = !mobile && viewport.matches;
  document.body.classList.toggle('desktop-pending', !allowed);
  document.getElementById('desktop-error').hidden = allowed;
  if (allowed) import('./app.mjs');
}
viewport.addEventListener('change', checkDesktop);
checkDesktop();
