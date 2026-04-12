// Declare CSS module for maplibre-gl
declare module 'maplibre-gl/dist/maplibre-gl.css' {
  const content: any;
  export default content;
}

// Optional: If you still get issues with maplibre-gl types
declare module 'maplibre-gl' {
  export = maplibregl;
}

// globals.d.ts - Type declarations for CSS imports

// Allows side-effect imports like import './globals.css'
declare module '*.css';

// Optional: Better typing for CSS Modules (if you use .module.css anywhere)
declare module '*.module.css' {
  const classes: { readonly [key: string]: string };
  export default classes;
}