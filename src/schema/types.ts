export type Level = 1 | 2 | 3 | 4 | 5 | 6;

export interface RteMark {
  type: string;
  attrs?: Record<string, unknown>;
}

// Structural document node, assignable to and from TipTap's JSONContent.
export interface RteNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: RteNode[];
  marks?: RteMark[];
  text?: string;
  kind?: never; // Prepared's discriminator must never appear on a document node
  [key: string]: unknown;
}

export interface LinkRule {
  protocols: string[];
  relative: boolean;
  force?: { target: '_blank' | '_self'; rel: string };
}

export interface Preset {
  readonly name: string;
  readonly nodes: {
    heading?: { levels: Level[] };
    blockquote?: true;
    bulletList?: true;
    orderedList?: true;
    horizontalRule?: true;
    codeBlock?: true;
    hardBreak: true;
    image?: { dataUrls?: boolean };
    table?: { placement: 'top' | 'anywhere' };
  };
  readonly marks: {
    bold?: true;
    italic?: true;
    underline?: true;
    strike?: true;
    code?: true;
    link?: LinkRule;
  };
}
