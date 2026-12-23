/* ==========================================================================
   Clario — Core Navigation, Silky Smooth Scroll & FAQ Accordion (Pure JS)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const header = document.getElementById("siteHeader");
  const navLinks = document.querySelectorAll(".pill-nav .nav-link");
  const sections = document.querySelectorAll("main > section[id]");
  const learnMoreBtn = document.getElementById("learnMoreBtn");
  const backToTopLinks = document.querySelectorAll('a[href="#home"]');
  const faqItems = document.querySelectorAll(".faq-item");

  /* ------------------------------------------------------------------------
     1. Sticky Header Backdrop on Scroll
  ------------------------------------------------------------------------ */
  const updateHeaderState = () => {
    if (!header) return;
    if (window.scrollY > 36) {
      header.classList.add("scrolled");
    } else {
      header.classList.remove("scrolled");
    }
  };

  updateHeaderState();
  window.addEventListener("scroll", updateHeaderState, { passive: true });

  /* ------------------------------------------------------------------------
     2. Custom 60fps Eased Smooth Scroll (Works Even When OS Reduces Motion)
  ------------------------------------------------------------------------ */
  const setActiveNav = (sectionId) => {
    navLinks.forEach((link) => {
      link.classList.toggle("active", link.dataset.section === sectionId);
    });
  };

  let activeScrollRaf = null;

  const smoothScrollTo = (targetId, duration = 700) => {
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;

    if (activeScrollRaf) {
      cancelAnimationFrame(activeScrollRaf);
      activeScrollRaf = null;
    }

    const headerOffset = targetId === "home" ? 0 : 72;
    const startY = window.pageYOffset || document.documentElement.scrollTop;
    const targetY =
      targetId === "home"
        ? 0
        : Math.max(0, targetEl.getBoundingClientRect().top + startY - headerOffset);
    const distance = targetY - startY;

    // Temporarily disable native CSS smooth-scroll during JS rAF animation to avoid stutter
    const htmlEl = document.documentElement;
    const prevBehavior = htmlEl.style.scrollBehavior;
    htmlEl.style.scrollBehavior = "auto";

    const startTime = performance.now();
    const easeInOutCubic = (t) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const step = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = easeInOutCubic(progress);
      window.scrollTo(0, startY + distance * eased);

      if (progress < 1) {
        activeScrollRaf = requestAnimationFrame(step);
      } else {
        activeScrollRaf = null;
        htmlEl.style.scrollBehavior = prevBehavior;
        setActiveNav(targetId);
      }
    };

    setActiveNav(targetId);
    activeScrollRaf = requestAnimationFrame(step);
  };

  navLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      const targetId = link.dataset.section;
      if (targetId) {
        event.preventDefault();
        smoothScrollTo(targetId, 720);
      }
    });
  });

  if (learnMoreBtn) {
    learnMoreBtn.addEventListener("click", (event) => {
      event.preventDefault();
      smoothScrollTo("about", 780);
    });
  }

  backToTopLinks.forEach((link) => {
    if (!link.classList.contains("nav-link")) {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        smoothScrollTo("home", 720);
      });
    }
  });

  /* ------------------------------------------------------------------------
     3. Active Pill Sync While Scrolling Through Sections
  ------------------------------------------------------------------------ */
  if ("IntersectionObserver" in window && sections.length > 0) {
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        if (activeScrollRaf) return;
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveNav(entry.target.id);
          }
        });
      },
      {
        rootMargin: "-35% 0px -50% 0px",
        threshold: 0,
      }
    );

    sections.forEach((section) => sectionObserver.observe(section));
  }

  /* ------------------------------------------------------------------------
     4. Help Center FAQ Accordion
  ------------------------------------------------------------------------ */
  faqItems.forEach((item) => {
    const trigger = item.querySelector(".faq-question");
    const answer = item.querySelector(".faq-answer");

    if (!trigger || !answer) return;

    trigger.addEventListener("click", () => {
      const isOpen = item.classList.contains("open");

      faqItems.forEach((other) => {
        if (other !== item) {
          other.classList.remove("open");
          const otherBtn = other.querySelector(".faq-question");
          const otherAns = other.querySelector(".faq-answer");
          if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
          if (otherAns) otherAns.style.maxHeight = null;
        }
      });

      if (isOpen) {
        item.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
        answer.style.maxHeight = null;
      } else {
        item.classList.add("open");
        trigger.setAttribute("aria-expanded", "true");
        answer.style.maxHeight = `${answer.scrollHeight}px`;
      }
    });
  });
});
