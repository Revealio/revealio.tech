/**
 * Load donation address from /api/config and show footer donation block(s).
 */
(function () {
  function run() {
    const blocks = [
      { container: document.getElementById('footer-donation'), input: document.getElementById('donation-address'), copyBtn: document.getElementById('copy-donation') },
      { container: document.getElementById('wiki-footer-donation'), input: document.getElementById('wiki-donation-address'), copyBtn: document.getElementById('wiki-copy-donation') },
    ].filter(function (b) { return b.container && b.input; });

    if (blocks.length === 0) return;

    function applyAddr(addr) {
      if (!addr || addr.length < 40) return false;
      if (!addr.startsWith('0x')) addr = '0x' + addr;
      blocks.forEach(function (b) {
        b.container.classList.remove('hidden');
        b.input.value = addr;
        if (b.copyBtn) {
          b.copyBtn.addEventListener('click', function () {
            b.input.select();
            navigator.clipboard.writeText(addr).then(function () {
              b.copyBtn.textContent = 'Copied';
              setTimeout(function () { b.copyBtn.textContent = 'Copy'; }, 2000);
            });
          });
        }
      });
      return true;
    }

    var tried = 0;
    function tryFetch() {
      fetch('/api/config')
        .then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (data) {
          var raw = (data && data.donationAddress) ? String(data.donationAddress) : '';
          var addr = raw.trim().replace(/^["']|["']$/g, '');
          if (!applyAddr(addr) && tried < 1) { tried++; setTimeout(tryFetch, 600); }
        })
        .catch(function () { if (tried < 1) { tried++; setTimeout(tryFetch, 600); } });
    }
    tryFetch();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
