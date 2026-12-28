// Reads a product barcode (EAN-13, EAN-8, UPC) from grey pixels. Only those readers are imported: the whole library is seven times the size.
// A phone's own BarcodeDetector is not there on iOS, so this is the one decoder for every device.
import BinaryBitmap from '@zxing/library/esm/core/BinaryBitmap';
import HybridBinarizer from '@zxing/library/esm/core/common/HybridBinarizer';
import MultiFormatUPCEANReader from '@zxing/library/esm/core/oned/MultiFormatUPCEANReader';
import RGBLuminanceSource from '@zxing/library/esm/core/RGBLuminanceSource';

const reader = new MultiFormatUPCEANReader();

/** The number in the picture, or null. `rgba` is what a canvas gives; the bars must run roughly upright. */
export function readBarcode(rgba: Uint8ClampedArray, width: number, height: number): string | null {
  const grey = new Uint8ClampedArray(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = (rgba[i * 4]! * 2 + rgba[i * 4 + 1]! * 5 + rgba[i * 4 + 2]!) >> 3;
  try {
    return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, width, height)))).getText();
  } catch {
    return null; // nothing readable in this frame
  }
}
