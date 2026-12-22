const DARK_THRESHOLD = 112;

export function themeEdges({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const dark = (row: number) => {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      const i = 4 * (row * width + x);
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return sum / width < DARK_THRESHOLD;
  };
  return { top: dark(0), bottom: dark(height - 1) };
}
