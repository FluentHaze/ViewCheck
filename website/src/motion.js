(() => {
  const root = document.documentElement;
  const story = document.querySelector('[data-scroll-story]');
  if (!story) return;
  const steps = [...story.querySelectorAll('[data-story-step]')];
  const buttons = [...story.querySelectorAll('[data-story-button]')];
  const panels = [...story.querySelectorAll('[data-story-panel]')];
  const controls = story.querySelector('.story-controls');
  const hero = document.querySelector('.hero');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const wide = matchMedia('(min-width: 850px) and (min-height: 680px)');
  const clamp = n => Math.min(1, Math.max(0, n));
  let active = -1, frame = 0, manual = -1, lastScroll = -1, observer;
  function select(index) {
    if (active === index) return;
    active = index;
    story.dataset.activeStep = String(index);
    steps.forEach((step, i) => step.classList.toggle('is-current', i === index));
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    panels.forEach((panel, i) => { panel.hidden = i !== index; });
    story.style.setProperty('--stage', String((index + 1) / panels.length));
  }
  function paint() {
    frame = 0;
    const y = window.scrollY;
    const max = root.scrollHeight - innerHeight;
    root.style.setProperty('--page-progress', String(max > 0 ? clamp(y / max) : 0));
    if (!reduced.matches && wide.matches) {
      const cue = innerHeight * .53;
      let index = 0;
      steps.forEach((step, i) => {
        if (step.getBoundingClientRect().top <= cue) index = i;
      });
      if (manual >= 0 && index !== manual && Math.abs(y - lastScroll) > 2) manual = -1;
      select(manual < 0 ? index : manual);
      const distance = clamp(y / Math.max(1, hero.offsetHeight));
      hero.style.setProperty('--hero-drift', (distance * -32).toFixed(2) + 'px');
      hero.style.setProperty('--hero-scale', (1 + distance * .035).toFixed(3));
    } else {
      hero.style.removeProperty('--hero-drift');
      hero.style.removeProperty('--hero-scale');
    }
    lastScroll = y;
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(paint); }
  function configure() {
    story.classList.toggle('is-scroll-enabled', !reduced.matches && wide.matches);
    root.classList.toggle('motion-enabled', !reduced.matches);
    manual = -1;
    observer?.disconnect();
    if (!reduced.matches && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        entries.forEach(({target,isIntersecting}) => {
          if (isIntersecting) { target.classList.add('has-entered'); observer.unobserve(target); }
        });
      }, { threshold: .12 });
      document.querySelectorAll('.section-heading,.feature,.localbox,.start-copy,.buildbox,.faq-grid').forEach(el => observer.observe(el));
    }
    schedule();
  }
  controls.hidden = false;
  select(0);
  buttons.forEach((button, index) => button.addEventListener('click', () => {
    select(index);
    if (!reduced.matches && wide.matches) {
      manual = index;
      steps[index].scrollIntoView({block: 'center', behavior: 'instant'});
      lastScroll = window.scrollY;
    }
  }));
  window.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('resize', schedule, {passive:true});
  window.addEventListener('pageshow', schedule);
  reduced.addEventListener('change', configure);
  wide.addEventListener('change', configure);
  configure();
})();
