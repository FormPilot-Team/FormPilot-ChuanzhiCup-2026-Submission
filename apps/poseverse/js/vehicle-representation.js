// 车辆视觉表示的唯一切换边界。该模块不依赖 Three.js，便于验证互斥和重复调用。
export function applyVehicleRepresentation({
  fallbackVehicleRoot,
  glbVehicleRoot,
  collisionProxy = null,
}, useGlb) {
  const showGlb = useGlb === true && !!glbVehicleRoot;
  if (fallbackVehicleRoot) fallbackVehicleRoot.visible = !showGlb;
  if (glbVehicleRoot) glbVehicleRoot.visible = showGlb;
  if (collisionProxy) collisionProxy.visible = false;
  return {
    fallbackVisible: fallbackVehicleRoot?.visible === true,
    glbVisible: glbVehicleRoot?.visible === true,
    collisionProxyVisible: collisionProxy?.visible === true,
  };
}
