// The original vehicle motion and camera remain owned by Scene3D.
const views = ['rear', 'left', 'right'];
export const carLayers = [...views.map(view => 'vehicles/car_player_rear_' + (view === 'rear' ? 'center' : view) + '.png'),
  'vehicles/car_rival_base_structure.png', 'vehicles/car_rival_body_paint_layer.png',
  ...['left', 'right'].flatMap(dir => ['base', 'paint'].map(layer => 'vehicles/car_rival_' + dir + '_' + layer + '.png'))];
const colors = { 'NR-16': 0x55b2a8, 'AX-09': 0xeeb848, 'VX-21': 0x5c94ce };

export function carView(steering, previous = 'rear') {
  if (steering < -0.045) return 'left';
  if (steering > 0.045) return 'right';
  if (previous === 'left' && steering < -0.018) return 'left';
  if (previous === 'right' && steering > 0.018) return 'right';
  return 'rear';
}

// Multiply only RGB. Preserve the paint mask's alpha and shading, then put the details on top.
function tint(base, paint, color) {
  const canvas = document.createElement('canvas');
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(paint, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const r = (color >> 16) / 255, g = ((color >> 8) & 255) / 255, b = (color & 255) / 255;
  for (let i = 0; i < data.length; i += 4) {
    data[i] *= r;
    data[i + 1] *= g;
    data[i + 2] *= b;
  }
  ctx.putImageData(image, 0, 0);
  ctx.drawImage(base, 0, 0);
  return canvas;
}

export async function loadCarSprites(THREE) {
  const images = await Promise.all(carLayers.map(async path => {
    const image = new Image();
    image.src = './neon/' + path;
    await image.decode();
    return image;
  }));
  const { naturalWidth: width, naturalHeight: height } = images[0];
  if (!width || !height || images.some(img => img.naturalWidth !== width || img.naturalHeight !== height)) {
    throw new Error('All car layers must share a canvas size');
  }
  function texture(image) {
    const map = new THREE.Texture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    return map;
  }
  const player = Object.fromEntries(views.map((view, index) => [view, texture(images[index])]));
  const rivals = new Map();
  return function makeSprite(rival) {
    if (rival && !rivals.has(rival.id)) {
      const paint = colors[rival.id] ?? rival.paint;
      rivals.set(rival.id, Object.fromEntries(views.map((view, i) => [
        view, texture(tint(images[3 + 2 * i], images[4 + 2 * i], paint)),
      ])));
    }
    const maps = rival ? rivals.get(rival.id) : player;
    const material = new THREE.SpriteMaterial({ map: maps.rear, alphaTest: 0.05, toneMapped: false, fog: false });
    const sprite = new THREE.Sprite(material);
    sprite.name = 'island-car';
    // Rival vehicles are excluded from track camera occluders, including their billboard.
    if (rival) sprite.raycast = () => {};
    sprite.center.set(0.5, 1 - 650 / 768);
    const span = rival ? 2.6 : 3.05;
    sprite.scale.set(span, span * height / width, 1);
    sprite.userData.rivalOwnedMaterials = [material];
    sprite.userData.view = 'rear';
    sprite.userData.steer = angle => {
      const next = carView(angle, sprite.userData.view);
      if (next !== sprite.userData.view) {
        sprite.userData.view = next;
        material.map = maps[next];
      }
    };
    return sprite;
  };
}
