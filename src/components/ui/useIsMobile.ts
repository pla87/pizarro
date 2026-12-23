"use client";

import { useMediaQuery } from "./useMediaQuery";

/** true en pantallas de móvil (por debajo de md). En el servidor, false. */
export const useIsMobile = (): boolean => useMediaQuery("(max-width: 767px)");
