(function () {
  var stored = null;
  try {
    stored = localStorage.getItem("theme");
  } catch {}
  var isDark =
    stored === "dark" ||
    (stored !== "light" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (isDark) document.documentElement.classList.add("dark");
})();
