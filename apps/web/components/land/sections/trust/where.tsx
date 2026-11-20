/**
 * A place's "where" line, with the data region's cloud region ("me-central-1", from the registry)
 * set in the code face and isolated, so it reads left to right inside Arabic text.
 */
export function Where({ text, code }: { text: string; code?: string }) {
  const at = code ? text.indexOf(code) : -1;
  if (!code || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <code className="tm-code" dir="ltr">
        {code}
      </code>
      {text.slice(at + code.length)}
    </>
  );
}
