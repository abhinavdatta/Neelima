/* Neelima website - small dependency-free enhancements.
   Mobile nav, FAQ accordion, screenshot lightbox, dismiss-pref notices,
   footer year. No network requests, no analytics, no storage beyond the
   two dismiss-pref localStorage keys written on this site. */
(function () {
  "use strict";

  /* ---------- Footer year ---------- */
  var yearEl = document.getElementById("footer-year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  /* ---------- Mobile navigation ---------- */
  var navToggle = document.querySelector(".nav-toggle");
  var mobileMenu = document.getElementById("mobile-menu");
  if (navToggle && mobileMenu) {
    var setMenu = function (open) {
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
      mobileMenu.classList.toggle("open", open);
      navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      if (open) {
        var first = mobileMenu.querySelector("a, button");
        if (first) first.focus();
      } else {
        navToggle.focus();
      }
    };
    navToggle.addEventListener("click", function () {
      setMenu(navToggle.getAttribute("aria-expanded") !== "true");
    });
    mobileMenu.addEventListener("click", function (e) {
      if (e.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && navToggle.getAttribute("aria-expanded") === "true") {
        setMenu(false);
      }
    });
  }

  /* ---------- FAQ accordion ---------- */
  document.querySelectorAll(".faq-q").forEach(function (btn) {
    var panel = btn.nextElementSibling;
    if (!panel) return;
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", open ? "false" : "true");
      panel.classList.toggle("open", !open);
    });
  });

  /* ---------- Screenshot lightbox ---------- */
  var lightbox = document.getElementById("lightbox");
  if (lightbox) {
    var backdrop = lightbox.querySelector(".lightbox-backdrop");
    var closeBtn = lightbox.querySelector(".lightbox-close");
    var lbImg = lightbox.querySelector(".lightbox-body img");
    var lbCaption = lightbox.querySelector(".lightbox-caption");
    var cards = Array.prototype.slice.call(document.querySelectorAll(".shot-card"));
    var lastFocus = null;
    var current = 0;

    var openAt = function (i) {
      if (!cards.length) return;
      current = (i + cards.length) % cards.length;
      var card = cards[current];
      var img = card.querySelector("img");
      if (lbImg && img) {
        /* reuse the rendered source (WebP where supported) */
        lbImg.src = img.currentSrc || img.src;
        var w = img.getAttribute("width");
        var h = img.getAttribute("height");
        if (w && h) {
          lbImg.setAttribute("width", w);
          lbImg.setAttribute("height", h);
        }
      }
      if (lbCaption) lbCaption.textContent = card.getAttribute("data-caption") || "";
      if (!lightbox.classList.contains("open")) {
        lastFocus = document.activeElement;
        lightbox.classList.add("open");
        document.body.classList.add("lb-locked");
      }
      if (closeBtn) closeBtn.focus();
    };

    var closeLb = function () {
      lightbox.classList.remove("open");
      document.body.classList.remove("lb-locked");
      if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
    };

    cards.forEach(function (card, i) {
      card.addEventListener("click", function () {
        openAt(i);
      });
    });
    if (backdrop) backdrop.addEventListener("click", closeLb);
    if (closeBtn) closeBtn.addEventListener("click", closeLb);
    document.addEventListener("keydown", function (e) {
      if (!lightbox.classList.contains("open")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeLb();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        openAt(current + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        openAt(current - 1);
      } else if (e.key === "Tab") {
        /* simple focus trap inside the lightbox */
        var focusables = lightbox.querySelectorAll("button, a[href]");
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  /* ---------- First-visit + cookie notices (dismiss prefs only) ---------- */
  var NOTICE_KEY = "neelima-site-notice-v1";
  var COOKIES_KEY = "neelima-site-cookies-v1";

  var store = {
    get: function (k) {
      try {
        return window.localStorage.getItem(k);
      } catch (err) {
        return null;
      }
    },
    set: function (k) {
      try {
        window.localStorage.setItem(k, "1");
      } catch (err) {
        /* storage unavailable: notice simply reappears next visit */
      }
    }
  };

  var privacyCard = document.querySelector(".notice-privacy");
  var cookiesCard = document.querySelector(".notice-cookies");

  var raiseCookie = function () {
    /* On wide screens the two cards sit in opposite corners (privacy right,
       cookies left) and never overlap. On narrow screens both are full-width
       bottom sheets, so the cookie card is raised above the privacy card. */
    var narrow = window.matchMedia && window.matchMedia("(max-width: 980px)").matches;
    if (narrow && privacyCard && cookiesCard && privacyCard.classList.contains("show") && cookiesCard.classList.contains("show")) {
      cookiesCard.style.bottom = privacyCard.offsetHeight + 28 + "px";
    }
  };

  if (privacyCard && !store.get(NOTICE_KEY)) {
    window.setTimeout(function () {
      privacyCard.classList.add("show");
      raiseCookie();
    }, 500);
    var ack = privacyCard.querySelector("[data-ack]");
    if (ack) {
      ack.addEventListener("click", function () {
        store.set(NOTICE_KEY);
        privacyCard.classList.remove("show");
        raiseCookie();
      });
    }
  }

  if (cookiesCard && !store.get(COOKIES_KEY)) {
    window.setTimeout(function () {
      cookiesCard.classList.add("show");
      raiseCookie();
    }, 1400);
    var got = cookiesCard.querySelector("[data-got]");
    if (got) {
      got.addEventListener("click", function () {
        store.set(COOKIES_KEY);
        cookiesCard.classList.remove("show");
        cookiesCard.style.bottom = "";
      });
    }
  }

  /* ---------- Scroll reveals ---------- */
  /* Section blocks fade up once as they enter the viewport. Nothing is
     hidden before this runs (the class is only added here), and reduced
     motion or a missing IntersectionObserver leaves the page fully visible.
     No timers, no network access. */
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var revealTargets = document.querySelectorAll("main section > .wrap > *");
  if (!reduceMotion && "IntersectionObserver" in window && revealTargets.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 });
    revealTargets.forEach(function (el) {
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
