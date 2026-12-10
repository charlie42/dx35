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
  const cls = 'h-[18px] w-[18px]';
  const sw = 1.45;
  switch (id) {
    case 'exposure':
      return <Sun className={cls} strokeWidth={sw} />;
    case 'density':
      return <Droplet className={cls} strokeWidth={sw} />;
    case 'contrast':
      return <Contrast className={cls} strokeWidth={sw} />;
    case 'highlights':
      return <SunDim className={cls} strokeWidth={sw} />;
    case 'shadows':
      return <Moon className={cls} strokeWidth={sw} />;
    case 'temperature':
      return <Thermometer className={cls} strokeWidth={sw} />;
    case 'tint':
      return <Pipette className={cls} strokeWidth={sw} />;
    case 'whiteCeiling':
      return <ArrowDownToLine className={cls} strokeWidth={sw} />;
    case 'blackFloor':
      return <Layers className={cls} strokeWidth={sw} />;
    case 'clarity':
      return <Triangle className={cls} strokeWidth={sw} />;
    case 'saturation':
      return <CircleDot className={cls} strokeWidth={sw} />;
    case 'vibrance':
      return <Sparkles className={cls} strokeWidth={sw} />;
    case 'skinTone':
      return <User className={cls} strokeWidth={sw} />;
    case 'splitTone':
      return <Palette className={cls} strokeWidth={sw} />;
    case 'hsl':
      return <SlidersHorizontal className={cls} strokeWidth={sw} />;
    case 'light':
      return <SunMedium className={cls} strokeWidth={sw} />;
    case 'grain':
      return <Grip className={cls} strokeWidth={sw} />;
    case 'halation':
      return <Disc className={cls} strokeWidth={sw} />;
    case 'softness':
      return <Feather className={cls} strokeWidth={sw} />;
    case 'purity':
      return <Gem className={cls} strokeWidth={sw} />;
    case 'dim':
      return <Eclipse className={cls} strokeWidth={sw} />;
    case 'dimChroma':
      return <Blend className={cls} strokeWidth={sw} />;
    case 'greyBalance':
      return <Scale className={cls} strokeWidth={sw} />;
    case 'vignette':
      return <Aperture className={cls} strokeWidth={sw} />;
  }
}
