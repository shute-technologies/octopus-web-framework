/** What a per-frame update takes (octopus 2): the seconds since the last frame. The host owns the frame and passes it. */
export interface OFFrameArgs {
  dt: number;
}
