/* The header: the theme button, the menu on narrow screens, and which section
   of the page is being read. */
const root = document.documentElement;
const themeButton = document.getElementById("theme-toggle");
const systemDark = matchMedia("(prefers-color-scheme: dark)");

const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);
const nameTheme = () => themeButton.setAttribute("aria-label", `Use the ${isDark() ? "light" : "dark"} theme`);
themeButton.addEventListener("click", () => {
  root.dataset.theme = isDark() ? "light" : "dark";
  try { localStorage.setItem("knomosis-theme", root.dataset.theme); } catch { /* storage is off */ }
  nameTheme();
});
systemDark.addEventListener("change", nameTheme);
nameTheme();

const menuButton = document.getElementById("menu-toggle");
const menu = document.getElementById("menu");
const setMenu = (open) => {
  menu.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
};
menuButton.addEventListener("click", () => setMenu(!menu.classList.contains("open")));
menu.addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !menu.classList.contains("open")) return;
  setMenu(false);
  menuButton.focus();
});

const links = new Map([...menu.querySelectorAll('a[href^="#"]')].map((a) => [a.hash.slice(1), a]));
const reading = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const link = links.get(target.id);
    if (isIntersecting) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
}, { rootMargin: "-30% 0px -70% 0px" }); // a line, so at most one section crosses it
for (const id of links.keys()) reading.observe(document.getElementById(id));
