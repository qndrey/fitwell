/** The name with the sticker as its F and the rest in the normal font. The sticker is drawn by apps/mcp/directory/icon.mjs. */
export function Logo() {
  return (
    <span role="img" aria-label="Fitwell" className="flex items-center text-[1.75rem] font-extrabold leading-none tracking-tight max-[359px]:text-2xl">
      <img src="/logo.svg" alt="" width={460} height={484} className="-mr-[0.07em] h-[1.35em] w-auto" />
      <span aria-hidden="true">itwell</span>
    </span>
  );
}
