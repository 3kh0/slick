type Dispatch = (action: unknown) => unknown;
type Creator = (...args: any[]) => unknown;
type UploadArgs = { file?: unknown } | undefined;

// Uploads after a flipped image wait for it, so a mixed drop keeps its order.
export function flipUploads(shouldFlip: (file: unknown) => file is File, flip: (file: File) => Promise<File>) {
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  return (original: Creator) =>
    (args: UploadArgs, ...rest: unknown[]) => {
      const file = args?.file;
      const flipping = shouldFlip(file);
      if (!flipping && !waiting) return original(args, ...rest);
      return (dispatch: Dispatch) => {
        const ready = flipping ? flip(file) : Promise.resolve(file);
        waiting++;
        const run = queue
          .then(() => ready)
          .then((upload) => dispatch(original(flipping ? { ...args, file: upload } : args, ...rest)))
          .finally(() => waiting--);
        queue = run.catch(() => {});
        return run;
      };
    };
}
