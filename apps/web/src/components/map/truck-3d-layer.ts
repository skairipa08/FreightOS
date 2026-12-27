import type { CustomLayerInterface, Map as GlMap } from 'maplibre-gl';
import type { LngLat } from './map-config';

export interface Truck3DLayerController {
  layer: CustomLayerInterface;
  updatePose: (position: LngLat, bearingDeg: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * Lazy-loads Three.js and creates an original lightweight 3D articulated European
 * semi-truck rendered directly on the MapLibre WebGL context.
 * Oriented in Mercator coordinates along the Valhalla road heading.
 */
export async function createTruck3DLayer(options: {
  id?: string;
  initialPosition: LngLat;
  initialBearingDeg: number;
  visible?: boolean;
}): Promise<Truck3DLayerController> {
  const [THREE, maplibre] = await Promise.all([
    import('three'),
    import('maplibre-gl'),
  ]);

  let position: LngLat = [options.initialPosition[0], options.initialPosition[1]];
  let bearingDeg = options.initialBearingDeg;
  let visible = options.visible ?? true;

  let mapRef: GlMap | null = null;
  let renderer: InstanceType<typeof THREE.WebGLRenderer> | null = null;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();

  // Lighting tuned for both daylight & dark map themes
  const ambient = new THREE.AmbientLight(0xffffff, 0.85);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, 1.35);
  sun.position.set(40, -60, 120).normalize();
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xaad4ff, 0.45);
  fill.position.set(-40, 60, 40).normalize();
  scene.add(fill);

  // Build original articulated European semi-truck (+Y forward in local plane, +Z up)
  const truck = new THREE.Group();
  const disposableGeoms: Array<{ dispose: () => void }> = [];
  const disposableMats: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T, list: Array<{ dispose: () => void }>): T => {
    list.push(item);
    return item;
  };

  const matTrailer = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38, metalness: 0.08, side: THREE.DoubleSide }), disposableMats);
  const matStripe = track(new THREE.MeshStandardMaterial({ color: 0x0b7a58, roughness: 0.32, metalness: 0.15, side: THREE.DoubleSide }), disposableMats);
  const matCab = track(new THREE.MeshStandardMaterial({ color: 0x0f5f47, roughness: 0.28, metalness: 0.28, side: THREE.DoubleSide }), disposableMats);
  const matGlass = track(new THREE.MeshStandardMaterial({ color: 0x1e2d3b, roughness: 0.12, metalness: 0.65, side: THREE.DoubleSide }), disposableMats);
  const matChassis = track(new THREE.MeshStandardMaterial({ color: 0x1f2933, roughness: 0.7, metalness: 0.4, side: THREE.DoubleSide }), disposableMats);
  const matTire = track(new THREE.MeshStandardMaterial({ color: 0x11161b, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide }), disposableMats);
  const matHeadlight = track(new THREE.MeshBasicMaterial({ color: 0xfff6d1, side: THREE.DoubleSide }), disposableMats);
  const matTaillight = track(new THREE.MeshBasicMaterial({ color: 0xe53935, side: THREE.DoubleSide }), disposableMats);
  const matShadow = track(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }), disposableMats);

  // Dimensions in meters (16.5 m articulated EU semi-truck)
  // Soft ground shadow oval
  const shadow = new THREE.Mesh(track(new THREE.PlaneGeometry(3.4, 17.8), disposableGeoms), matShadow);
  shadow.position.set(0, -1.0, 0.05);
  truck.add(shadow);

  // Chassis rails
  const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 15.8, 0.55), disposableGeoms), matChassis);
  chassis.position.set(0, -0.6, 0.85);
  truck.add(chassis);

  // Curtainsider semi-trailer (13.4m x 2.55m x 2.9m)
  const trailer = new THREE.Mesh(track(new THREE.BoxGeometry(2.55, 13.4, 2.85), disposableGeoms), matTrailer);
  trailer.position.set(0, -2.1, 2.55);
  truck.add(trailer);

  // FreightOS emerald brand stripe on both sides & roof trim
  const stripeGeo = track(new THREE.BoxGeometry(2.61, 13.2, 0.42), disposableGeoms);
  const stripe = new THREE.Mesh(stripeGeo, matStripe);
  stripe.position.set(0, -2.1, 2.15);
  truck.add(stripe);

  // Tractor cab (front)
  const cab = new THREE.Mesh(track(new THREE.BoxGeometry(2.48, 2.35, 2.55), disposableGeoms), matCab);
  cab.position.set(0, 6.25, 2.25);
  truck.add(cab);

  // Aerodynamic roof fairing
  const fairing = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 1.5, 0.65), disposableGeoms), matCab);
  fairing.position.set(0, 5.85, 3.65);
  truck.add(fairing);

  // Windshield
  const windshield = new THREE.Mesh(track(new THREE.BoxGeometry(2.26, 0.14, 0.95), disposableGeoms), matGlass);
  windshield.position.set(0, 7.42, 2.65);
  truck.add(windshield);

  // Headlights
  const lightGeo = track(new THREE.BoxGeometry(0.45, 0.12, 0.22), disposableGeoms);
  const hlLeft = new THREE.Mesh(lightGeo, matHeadlight);
  hlLeft.position.set(-0.82, 7.44, 1.2);
  const hlRight = new THREE.Mesh(lightGeo, matHeadlight);
  hlRight.position.set(0.82, 7.44, 1.2);
  truck.add(hlLeft, hlRight);

  // Taillights
  const tlLeft = new THREE.Mesh(lightGeo, matTaillight);
  tlLeft.position.set(-0.92, -8.82, 1.15);
  const tlRight = new THREE.Mesh(lightGeo, matTaillight);
  tlRight.position.set(0.92, -8.82, 1.15);
  truck.add(tlLeft, tlRight);

  // 5 axle wheels (tractor steer, tractor drive, 3 trailer axles)
  const wheelGeo = track(new THREE.CylinderGeometry(0.52, 0.52, 0.36, 12), disposableGeoms);
  wheelGeo.rotateZ(Math.PI / 2);
  const axleYs = [6.3, 3.9, -4.6, -5.9, -7.2];
  for (const y of axleYs) {
    const wl = new THREE.Mesh(wheelGeo, matTire);
    wl.position.set(-1.18, y, 0.52);
    const wr = new THREE.Mesh(wheelGeo, matTire);
    wr.position.set(1.18, y, 0.52);
    truck.add(wl, wr);
  }

  scene.add(truck);

  const l = new THREE.Matrix4();
  const s = new THREE.Matrix4();
  const rotZ = new THREE.Matrix4();
  const m = new THREE.Matrix4();

  const layer: CustomLayerInterface = {
    id: options.id ?? 'freightos-truck-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, gl) {
      mapRef = map;
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },
    render(_gl, renderArgs) {
      if (!renderer || !visible || !mapRef) return;
      const merc = maplibre.MercatorCoordinate.fromLngLat(position, 0);
      const metersScale = merc.meterInMercatorCoordinateUnits();
      // Keep the 16.5m articulated EU truck clearly visible across z12.5-z18
      const zoom = mapRef.getZoom();
      const visualBoost = zoom >= 16.0 ? 1.8 : Math.min(20, Math.pow(2, (16.0 - zoom) * 0.8) * 1.8);
      const scale = metersScale * visualBoost;

      const radBearing = (-bearingDeg * Math.PI) / 180;
      l.makeTranslation(merc.x, merc.y, (merc.z ?? 0) + metersScale * 0.6);
      s.makeScale(scale, -scale, scale);
      rotZ.makeRotationZ(radBearing);

      const matrixArr = renderArgs.defaultProjectionData.mainMatrix;
      m.fromArray(matrixArr);
      camera.projectionMatrix = m.multiply(l).multiply(s).multiply(rotZ);

      renderer.resetState();
      renderer.render(scene, camera);
    },
    onRemove() {
      renderer?.dispose();
      renderer = null;
      mapRef = null;
    },
  };

  return {
    layer,
    updatePose(nextPos, nextBearingDeg) {
      position = [nextPos[0], nextPos[1]];
      bearingDeg = nextBearingDeg;
      mapRef?.triggerRepaint();
    },
    setVisible(nextVisible) {
      visible = nextVisible;
      mapRef?.triggerRepaint();
    },
    dispose() {
      disposableGeoms.forEach(g => g.dispose());
      disposableMats.forEach(mat => mat.dispose());
      renderer?.dispose();
      renderer = null;
    },
  };
}
