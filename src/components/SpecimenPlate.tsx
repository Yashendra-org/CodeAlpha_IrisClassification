import { useState } from 'react';
import type { SpeciesName } from '../types';

export const SPECIES_META: Record<
  SpeciesName,
  {
    binomial: string;
    commonName: string;
    imageSrc: string;
    accentHex: string;
    swatchClass: string;
    textAccentClass: string;
    morphology: string;
    petalRange: string;
  }
> = {
  setosa: {
    binomial: 'Iris setosa',
    commonName: 'Bristle-pointed Iris',
    imageSrc: '/src/assets/images/iris_setosa_1798705210311.jpg',
    accentHex: '#0F766E',
    swatchClass: 'bg-[#0F766E]',
    textAccentClass: 'text-[#0F766E]',
    morphology: 'Linearly separable from other species via compact petal geometry.',
    petalRange: 'Petal 1.0–1.9 cm × 0.1–0.6 cm',
  },
  versicolor: {
    binomial: 'Iris versicolor',
    commonName: 'Blue Flag Iris',
    imageSrc: '/src/assets/images/iris_versicolor_1798705211080.jpg',
    accentHex: '#2563EB',
    swatchClass: 'bg-[#2563EB]',
    textAccentClass: 'text-[#2563EB]',
    morphology: 'Intermediate proportions; slight boundary overlap with virginica.',
    petalRange: 'Petal 3.0–5.1 cm × 1.0–1.8 cm',
  },
  virginica: {
    binomial: 'Iris virginica',
    commonName: 'Southern Blue Flag',
    imageSrc: '/src/assets/images/iris_virginica_1798705211390.jpg',
    accentHex: '#6D28D9',
    swatchClass: 'bg-[#6D28D9]',
    textAccentClass: 'text-[#6D28D9]',
    morphology: 'Largest average petal width and length across the dataset.',
    petalRange: 'Petal 4.5–6.9 cm × 1.4–2.5 cm',
  },
};

interface SpecimenPlateProps {
  species: SpeciesName;
  compact?: boolean;
}

export function SpecimenPlate({ species, compact = false }: SpecimenPlateProps) {
  const [failed, setFailed] = useState(false);
  const meta = SPECIES_META[species];

  return (
    <div
      className={`relative overflow-hidden bg-[#F1F5F9] ${
        compact ? 'aspect-[4/3] w-full' : 'aspect-[4/3] w-full'
      }`}
    >
      {!failed ? (
        <img
          src={meta.imageSrc}
          alt={`${meta.binomial} (${meta.commonName}) botanical herbarium specimen`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out hover:scale-[1.02]"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#F1F5F9] to-[#E2E8F0] p-6 text-center">
          <svg
            viewBox="0 0 64 64"
            className="mb-3 h-10 w-10 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M32 54V26" />
            <path d="M32 26C24 22 18 14 22 8C28 8 32 16 32 26Z" />
            <path d="M32 26C40 22 46 14 42 8C36 8 32 16 32 26Z" />
            <path d="M32 30C20 28 12 34 14 42C22 42 29 36 32 30Z" />
            <path d="M32 30C44 28 52 34 50 42C42 42 35 36 32 30Z" />
          </svg>
          <span className="text-sm font-semibold italic text-slate-700">{meta.binomial}</span>
          <span className="mt-1 font-mono text-xs text-slate-500">{meta.petalRange}</span>
        </div>
      )}
    </div>
  );
}
