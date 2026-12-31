(function () {
  // Mirrors src/lib/hooks/useHaptic.ts, which this static page can't import.
  function triggerHaptic() {
    try {
      var isPhone = window.matchMedia(
        "(max-width: 640px) or ((hover: none) and (pointer: coarse))",
      ).matches;
      var stored = JSON.parse(localStorage.getItem("kanso-ui-state"));
      var hapticsEnabled = stored?.state?.hapticsEnabled !== false;
      if (isPhone && hapticsEnabled && navigator.vibrate) {
        navigator.vibrate(15); // "toggle" tier — navigation action, see DESIGN_SYSTEM.md
      }
    } catch {}
  }

  document.getElementById("retry-btn").addEventListener("click", function () {
    triggerHaptic();
    window.location.reload();
  });
  document.getElementById("home-btn").addEventListener("click", triggerHaptic);
})();
