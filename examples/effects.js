// Three tiny, reversible experiments. The links are pinned to the implementations
// used to check the math. No network, media files or sound device are needed.
const ff='https://github.com/FFmpeg/FFmpeg/blob/46e252448690d1b497dbf80b11c8230e2c20a63f/libavfilter/';
const three='https://github.com/mrdoob/three.js/blob/61de141e9c36721b1a339eb497f3b9f6a9d68bdb/src/cameras/PerspectiveCamera.js';
const demo=(stage,title,caption,from,to,mode)=>({type:'effect',stage,title,caption,from,to,mode});
const test=(question,options,answer,explain)=>({type:'quiz',title:question,stage:'Try it',quiz:{question,options,answer,explain},caption:'Choose an answer with 1, 2 or 3.'});

export const effects=[
  {id:'vertigo',project:'Three.js',title:'How does a movie bend a hallway?',
   sources:[three+'#L189-L197',three+'#L353-L377'],
   brief:'Give the camera a dolly zoom. Let me set the distance to a subject. Keep its height on screen constant as the camera backs away. Compare the subject and a distant object at both endpoints.',
   slides:[
    demo('In the director’s chair','How does a movie bend a hallway?',
      'Watch the floating diamond. It stays the same size while the world behind it swells. The hallway is perfectly still. What moved?',0,1,'both'),
    demo('One change','Walk the camera backwards',
      'The diamond was close. The skyline was already far away. Moving back shrinks the diamond much faster. Use [ and ] to move the camera yourself.',0,1,'move'),
    demo('One change','Stand still and zoom in',
      'Imagine cropping a photo and enlarging the middle. Everything in the picture grows by the same factor. You haven’t changed where you’re standing.',0,1,'zoom'),
    demo('Put them together','Double the distance. Double the zoom.',
      'When the camera is twice as far from the diamond, twice the zoom cancels the change. The skyline is nowhere near twice as far away. It grows. This is a dolly zoom.',0,1,'both'),
    test('What if the skyline were painted on a flat board right beside the diamond?',
      ['Both would keep their size','Only the skyline would grow','Only the diamond would shrink'],0,
      'Objects at the same distance get the same compensation. The illusion needs depth.'),
  ]},
  {id:'key',project:'FFmpeg',title:'Why did the spaceship lose a window?',
   sources:[ff+'vf_colorkey.c#L46-L61',ff+'vf_colorkey.c#L218-L219'],
   brief:'Add a live preview for removing a green backdrop. Show which colors will disappear before exporting. Test a shadow on the backdrop and a green window we want to keep.',
   slides:[
    demo('Behind the scenes','Why did the spaceship lose a window?',
      'A tiny model was filmed against green cloth. Let the editor replace green with space. Watch the shadow on the cloth and the color of the window.',0,1,'key'),
    demo('Too strict','One shade is never enough',
      'The bright cloth disappears. The folds are a slightly darker green, so they stay. Imagine measuring the distance from each color to the green we chose.',0,.07,'key'),
    demo('Just enough','Make room for the shadows',
      'The editor now accepts nearby shades. The last fold disappears while the glass survives. Press ] to widen the range until you can see stars through the window.',.07,.23,'key'),
    demo('Too generous','Even the window turns invisible',
      'With a wide enough range, the glass counts as green too. FFmpeg sets those pixels to transparent. Another layer supplies the stars. Use [ to bring the window back.',.23,.85,'key'),
    test('The actor’s shirt is exactly the same green as the backdrop. Can a stricter color cutoff save just the shirt?',
      ['Yes, use a tiny range','No, both colors match equally','Yes, use the widest range'],1,
      'A color check alone cannot tell them apart. Change the clothing or mark the area to protect.'),
  ]},
  {id:'mix',project:'FFmpeg',title:'Why does the dance floor go quiet?',
   sources:[ff+'af_afade.c#L76-L90',ff+'af_afade.c#L506-L513'],
   brief:'Build a crossfade control with linear and quarter-sine curves. Measure the middle with two unrelated signals of equal average power. Check the endpoints and leave headroom for peaks.',
   slides:[
    demo('In the booth','Why does the dance floor go quiet?',
      'A DJ slides from one song to another. The colored waves show how much of each song gets through. Watch the power meter halfway across. No speakers needed.',0,.5,'linear'),
    demo('The dip','Two halves can make half',
      'Use two equally strong, unrelated tracks. Halving the wave height quarters its power. A quarter plus a quarter leaves only half the original average power.',1,.5,'linear'),
    demo('The fix','Bend the fade',
      'Follow a quarter circle instead of a straight line. Both tracks reach about 71% in the middle. Squaring and adding those amounts gives roughly 100% power. Try [ and ] to mix.',0,.5,'sine'),
    test('The meter assumes unrelated songs. What if you mix two perfectly aligned copies of the same song?',
      ['The copies cancel out','Nothing changes','Their waves reinforce each other'],2,
      'Matching waves add directly. Two copies at 71% can make a peak near 142%. This meter predicts average power for unrelated tracks only.'),
  ]},
];

// The projection scale shared by objects in a perspective view is zoom / distance
// when the base field of view and the viewport size stay fixed.
export function camera(mode,t){
  const distance=mode==='zoom'?1:1+t, zoom=mode==='move'?1:1+t;
  return {distance,zoom,subject:zoom/distance,sky:zoom*9/(distance+8)};
}
export const colorDistance=(r,g,b)=>Math.hypot(r,255-g,b)/(255*Math.sqrt(3));
export function gains(mode,t){
  // Continuous limit of the two opposing sample indices in acrossfade.
  const a=mode==='sine'?Math.cos(t*Math.PI/2):1-t;
  const b=mode==='sine'?Math.sin(t*Math.PI/2):t;
  return {a,b,power:a*a+b*b};
}
