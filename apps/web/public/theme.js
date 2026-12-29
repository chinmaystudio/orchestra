(() => {
  try {
    const saved = localStorage.getItem("orchestra:theme");
    document.documentElement.dataset.theme =
      saved === "dark" || saved === "light"
        ? saved
        : matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
  } catch {}
})();
