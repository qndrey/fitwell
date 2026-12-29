// A picture imported by a view is embedded by the build (esbuild's dataurl loader) and arrives as a data: address.
declare module '*.webp' {
  const src: string;
  export default src;
}
