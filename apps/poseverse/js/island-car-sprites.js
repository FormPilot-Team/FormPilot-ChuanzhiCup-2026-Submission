// The original vehicle motion and camera remain owned by Scene3D.
const views = ['rear', 'left', 'right'];
export const carLayers = [...views.map(view => 'cars/' + view + '.png'), 'cars/rival-base.png', 'cars/rival-paint.png'];
const colors = { 'NR-16': 0x368f92, 'AX-09': 0xf3be49, 'VX-21': 0x83aaca };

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
      rivals.set(rival.id, texture(tint(images[3], images[4], paint)));
    }
    const map = rival ? rivals.get(rival.id) : player.rear;
    const material = new THREE.SpriteMaterial({ map, alphaTest: 0.05, toneMapped: false });
    const sprite = new THREE.Sprite(material);
    sprite.name = 'island-car';
    sprite.center.set(0.5, 0);
    sprite.scale.set(1.55, 1.55 * height / width, 1);
    sprite.userData.rivalOwnedMaterials = [material];
    if (!rival) {
      sprite.userData.view = 'rear';
      sprite.userData.steer = angle => {
        const next = carView(angle, sprite.userData.view);
        if (next !== sprite.userData.view) {
          sprite.userData.view = next;
          material.map = player[next];
        }
      };
    }
    return sprite;
  };
}
