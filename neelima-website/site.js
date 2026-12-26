/* Neelima website: small progressive enhancements. No tracking, no network calls. */
(function () {
  document.documentElement.classList.add("js");

  /* Mobile navigation */
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    nav.addEventListener("click", function (event) {
      if (event.target.closest && event.target.closest("a") && nav.classList.contains("open")) {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* First-visit legal notice and informational cookie notice.
     Only local storage flags; nothing leaves the browser. */
  function readFlag(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeFlag(key) {
    try { localStorage.setItem(key, "1"); } catch (e) { /* storage may be unavailable */ }
  }
  [
    ["legal-notice", "neelima.legal-notice.dismissed"],
    ["cookie-notice", "neelima.cookie-notice.dismissed"]
  ].forEach(function (pair) {
    var box = document.getElementById(pair[0]);
    if (!box) return;
    if (readFlag(pair[1]) !== "1") box.hidden = false;
    var button = box.querySelector("[data-dismiss]");
    if (button) {
      button.addEventListener("click", function () {
        box.hidden = true;
        writeFlag(pair[1]);
      });
    }
  });

  /* Accessible screenshot lightbox using the native dialog element. */
  var dialog = document.getElementById("lightbox");
  var img = document.getElementById("lightbox-img");
  var caption = document.getElementById("lightbox-caption");
  if (dialog && img && typeof dialog.showModal === "function") {
    document.querySelectorAll(".shot").forEach(function (button) {
      button.addEventListener("click", function () {
        img.src = button.getAttribute("data-full") || "";
        img.alt = button.getAttribute("data-caption") || "";
        if (caption) caption.textContent = button.getAttribute("data-caption") || "";
        dialog.showModal();
      });
    });
    var close = dialog.querySelector(".lightbox-close");
    if (close) close.addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", function () {
      img.removeAttribute("src");
      img.alt = "";
    });
  }

  /* Scroll reveals: section blocks fade up once when they enter the viewport.
     Nothing is hidden before this script runs, and reduced motion gets a
     plain, fully visible page. No timers, no network access. */
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var targets = document.querySelectorAll(".section > .container > *");
  if (!reduceMotion && "IntersectionObserver" in window && targets.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 });
    targets.forEach(function (el) {
      var idx = 0;
      var sib = el;
      while ((sib = sib.previousElementSibling)) idx++;
      el.style.setProperty("--reveal-delay", (Math.min(idx, 5) * 40) + "ms");
      el.classList.add("reveal");
      var rect = el.getBoundingClientRect();
      if (rect.top < (window.innerHeight || 800) * 0.98 && rect.bottom > 0) {
        el.classList.add("in");
      } else {
        io.observe(el);
      }
    });
  }
})();
