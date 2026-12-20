'use client';

import { useEffect, useRef } from 'react';
import {
  BufferGeometry, Color, Line, LineBasicMaterial, Mesh, MeshBasicMaterial,
  OrthographicCamera, QuadraticBezierCurve3, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { cities, corridors, project } from './network-data';

export default function Network3d({ onFallback }: { onFallback: () => void }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      onFallback();
      return;
    }

    const scene = new Scene();
    const camera = new OrthographicCamera(0, 100, 0, -60, 0.1, 200);
    camera.position.z = 100;
    const lineMaterial = new LineBasicMaterial({ color: new Color('#32d6a0'), transparent: true, opacity: 0.85 });
    const markerMaterial = new MeshBasicMaterial({ color: new Color('#d5ffed') });
    const markerGeometry = new SphereGeometry(0.45, 8, 8);
    const paths = corridors.map(([from, to]) => {
      const start = project(cities[from]);
      const finish = project(cities[to]);
      const curve = new QuadraticBezierCurve3(
        new Vector3(start.x, -start.y * 0.6, 0),
        new Vector3((start.x + finish.x) / 2, -(start.y + finish.y) * 0.3 + 4, 12),
        new Vector3(finish.x, -finish.y * 0.6, 0),
      );
      const geometry = new BufferGeometry().setFromPoints(curve.getPoints(24));
      const marker = new Mesh(markerGeometry, markerMaterial);
      scene.add(new Line(geometry, lineMaterial), marker);
      return { curve, geometry, marker };
    });

    element.append(renderer.domElement);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    const resize = new ResizeObserver(() => {
      renderer.setSize(element.clientWidth, element.clientHeight, false);
      renderer.render(scene, camera);
    });
    resize.observe(element);

    const visibility = new IntersectionObserver(([entry]) => {
      renderer.setAnimationLoop(entry.isIntersecting ? (time: number) => {
        paths.forEach(({ curve, marker }, index) => {
          curve.getPoint((time / 4200 + index / paths.length) % 1, marker.position);
        });
        renderer.render(scene, camera);
      } : null);
    });
    visibility.observe(element);
    renderer.domElement.addEventListener('webglcontextlost', onFallback);

    return () => {
      visibility.disconnect();
      resize.disconnect();
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener('webglcontextlost', onFallback);
      paths.forEach(({ geometry }) => geometry.dispose());
      markerGeometry.dispose();
      markerMaterial.dispose();
      lineMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onFallback]);

  return <div className="corridor-webgl" aria-hidden="true" ref={host} />;
}
