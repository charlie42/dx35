import {
  Aperture,
  ArrowDownToLine,
  Blend,
  CircleDot,
  Contrast,
  Disc,
  Droplet,
  Eclipse,
  Feather,
  Gem,
  Grip,
  Layers,
  Moon,
  Palette,
  Pipette,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SunDim,
  SunMedium,
  Thermometer,
  Triangle,
  User,
} from 'lucide-react';
import type React from 'react';
import type { AdjustToolId } from '../../../config/controls';

export function getAdjustIcon(id: AdjustToolId): React.ReactNode {
  const cls = 'h-6 w-6';
  switch (id) {
    case 'exposure':
      return <Sun className={cls} strokeWidth={1.6} />;
    case 'density':
      return <Droplet className={cls} strokeWidth={1.6} />;
    case 'contrast':
      return <Contrast className={cls} strokeWidth={1.6} />;
    case 'highlights':
      return <SunDim className={cls} strokeWidth={1.6} />;
    case 'shadows':
      return <Moon className={cls} strokeWidth={1.6} />;
    case 'temperature':
      return <Thermometer className={cls} strokeWidth={1.6} />;
    case 'tint':
      return <Pipette className={cls} strokeWidth={1.6} />;
    case 'whiteCeiling':
      return <ArrowDownToLine className={cls} strokeWidth={1.6} />;
    case 'blackFloor':
      return <Layers className={cls} strokeWidth={1.6} />;
    case 'clarity':
      return <Triangle className={cls} strokeWidth={1.6} />;
    case 'saturation':
      return <CircleDot className={cls} strokeWidth={1.6} />;
    case 'vibrance':
      return <Sparkles className={cls} strokeWidth={1.6} />;
    case 'skinTone':
      return <User className={cls} strokeWidth={1.6} />;
    case 'splitTone':
      return <Palette className={cls} strokeWidth={1.6} />;
    case 'hsl':
      return <SlidersHorizontal className={cls} strokeWidth={1.6} />;
    case 'light':
      return <SunMedium className={cls} strokeWidth={1.6} />;
    case 'grain':
      return <Grip className={cls} strokeWidth={1.6} />;
    case 'halation':
      return <Disc className={cls} strokeWidth={1.6} />;
    case 'softness':
      return <Feather className={cls} strokeWidth={1.6} />;
    case 'purity':
      return <Gem className={cls} strokeWidth={1.6} />;
    case 'dim':
      return <Eclipse className={cls} strokeWidth={1.6} />;
    case 'dimChroma':
      return <Blend className={cls} strokeWidth={1.6} />;
    case 'greyBalance':
      return <Scale className={cls} strokeWidth={1.6} />;
    case 'vignette':
      return <Aperture className={cls} strokeWidth={1.6} />;
  }
}
