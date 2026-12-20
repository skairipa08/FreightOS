'use client';

import Image from 'next/image';
import dashboardPreview from '../../../public/previews/dashboard.png';
import marketplacePreview from '../../../public/previews/marketplace.png';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import type { HomeCopy } from './home-copy';

export function ProductStory({ copy }: { copy: HomeCopy }) {
  const previews = [
    { title: copy.dashboard, description: copy.dashboardText, image: dashboardPreview, href: '/app/overview' },
    { title: copy.listings, description: copy.listingsText, image: marketplacePreview, href: '/app/marketplace' },
  ];
  const [index, setIndex] = useState(0);
  const selected = previews[index];
  const section = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const id = useId();

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const preference = matchMedia('(prefers-reduced-motion: no-preference)');
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (!preference.matches) return;
      void Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(([{ gsap }, { ScrollTrigger }]) => {
        if (cancelled || !preference.matches) return;
        gsap.registerPlugin(ScrollTrigger);
        const media = gsap.matchMedia(element);
        media.add('(prefers-reduced-motion: no-preference)', () => {
          const timeline = gsap.timeline({
            scrollTrigger: { trigger: element, start: 'top 88%', end: 'bottom 45%', scrub: 0.45 },
          });
          timeline.fromTo('.story-progress', { scaleX: 0 }, { scaleX: 1, ease: 'none' }, 0)
            .fromTo('.cinema-story-copy h2', { y: 12 }, { y: 0, ease: 'none' }, 0)
            .fromTo('.story-screen', { y: 24, opacity: 0.8 }, { y: 0, opacity: 1, ease: 'none' }, 0);
          element.dataset.scrollStory = 'active';
          return () => { delete element.dataset.scrollStory; };
        });
        cleanup = () => media.revert();
      }).catch(() => { /* The preview is readable if the animation chunk is unavailable. */ });
    }, { rootMargin: '240px' });
    observer.observe(element);
    return () => { cancelled = true; observer.disconnect(); cleanup?.(); };
  }, []);

  return <section className="cinema-story cinema-section" id="product" ref={section}>
    <div className="cinema-story-copy">
      <h2>{copy.story}</h2>
      <p>{copy.storyIntro}</p>
      <div className="story-selector" role="group" aria-label={copy.previews}>
        {previews.map((preview, position) => <button key={preview.href} type="button" aria-pressed={position === index} onClick={() => setIndex(position)}>
          {/* Shared active background adapted from Motion Primitives, MIT, copyright 2024 ibelick. */}
          {index === position && <motion.span className="story-tab-background" aria-hidden="true"
            layoutId={reduce ? undefined : id} transition={{ duration: reduce ? 0 : 0.2 }} />}
          <span>{preview.title}</span>
        </button>)}
      </div>
      <p aria-live="polite">{selected.description}</p>
      <Link className="s2-subtle-link" href={selected.href}>{copy.previewLink}<ArrowUpRight size={17} /></Link>
    </div>
    <figure className="story-screen">
      <div className="story-chrome"><span>FREIGHTOS</span><span>{selected.title} / {copy.demoLabel}</span></div>
      <div className="story-track" aria-hidden="true"><span className="story-progress" /></div>
      <Image src={selected.image} alt={selected.title} width={1440} height={900} sizes="(max-width: 820px) 92vw, 62vw" />
    </figure>
  </section>;
}
