"use client";

import { catchError } from "next/error";

/** 안의 조각이 실패하면 그 조각만 숨긴다(화면 전체가 오류 화면이 되지 않게) */
export const HideOnError = catchError(() => null);
