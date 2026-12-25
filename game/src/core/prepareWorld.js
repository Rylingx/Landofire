// Heavy one-off work done behind the loading screen, so that the first minutes of play do not stutter.
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export async function prepareWorld(game, models, frame = nextFrame) {
  await Promise.all(models);                       // character, sedan, pedestrians
  // let traffic and crowds appear before the player sees the street (in small slices, the slides stay smooth)
  for (let i = 0; i < 18; i++) {
    for (let k = 0; k < 10; k++) game.update(1 / 60);
    await frame();
  }
  game.render(1, 1 / 60);                          // creates the meshes of everything that has spawned
  await frame();
  await game.renderer.warmup?.();                  // compiles shaders and uploads geometry and textures to the GPU
  await frame();
  // loading frames say nothing about how fast the game runs
  game.resolution.reset(); game.perf.samples.length = 0; game.perf.lowCount = 0;
  game._applyResolution();
}
