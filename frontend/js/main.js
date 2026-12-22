/* ==========================================================================
   Clario — Core Navigation, Smooth Scroll & FAQ Accordion (Pure JavaScript)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const header = document.getElementById("siteHeader");
  const navLinks = document.querySelectorAll(".pill-nav .nav-link");
  const sections = document.querySelectorAll("main > section[id]");
  const learnMoreBtn = document.getElementById("learnMoreBtn");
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
     2. Smooth Scroll for Navbar Links & "Learn More" Button
  ------------------------------------------------------------------------ */
  const setActiveNav = (sectionId) => {
    navLinks.forEach((link) => {
      link.classList.toggle("active", link.dataset.section === sectionId);
    });
  };

  const smoothScrollTo = (targetId) => {
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;

    targetEl.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    setActiveNav(targetId);
  };

  navLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      const targetId = link.dataset.section;
      if (targetId) {
        event.preventDefault();
        smoothScrollTo(targetId);
      }
    });
  });

  if (learnMoreBtn) {
    learnMoreBtn.addEventListener("click", (event) => {
      event.preventDefault();
      smoothScrollTo("about");
    });
  }

  /* ------------------------------------------------------------------------
     3. Active Pill Sync While Scrolling Through Sections
  ------------------------------------------------------------------------ */
  if ("IntersectionObserver" in window && sections.length > 0) {
    const sectionObserver = new IntersectionObserver(
      (entries) => {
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
