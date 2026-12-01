// URL is a global in Node and browsers. This is the slice the renderer uses, so the DOM lib can stay out.
declare class URL {
  constructor(url: string);
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
}
