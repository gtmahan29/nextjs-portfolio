import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import localFont from "next/font/local";
import "../journey/journey.css";
import "@/components/journey/closing.css";
import JourneyReveal from "@/components/journey/reveal";
import HeaderTheme from "@/components/journey/header-theme";
import MotionSetup from "@/components/journey/motion-setup";
import {
  JourneyFooter,
  JourneyHeader,
  WordmarkDefs,
} from "@/components/journey/sections";

import StudioOpening from "./studio-opening";
import StudioHall from "@/components/journey/studio-hall";
import GlassFolder from "@/components/journey/glass-folder";
import StudioStory from "./studio-story";
import Pricing from "@/components/journey/pricing";
import ProjectCaseViewer from "@/components/journey/project-case-viewer";
import "./studio.css";

const pageFont = Outfit({ subsets: ["latin"], display: "swap", variable: "--font-page" });
const displayFont = localFont({ src: "../../public/fonts/Yorkmade.woff2", weight: "700", display: "swap", variable: "--font-display" });

export const metadata: Metadata = {
  title: "Studio",
  alternates: { canonical: "/studio" },
  description: "Explore websites, apps and platforms, browse selected projects and find a scope for your build.",
};

export default function StudioPage() {
  return (
    <div className={`jny-root ${pageFont.variable} ${displayFont.variable}`} id="top">
      <WordmarkDefs />
      <JourneyHeader studio />
      <main>
        <StudioOpening />
        <StudioHall />
        <StudioStory />
        <GlassFolder />
        <div className="jny-chapters so-studio-pricing"><Pricing /></div>
      </main>
      <ProjectCaseViewer />
      <JourneyFooter studio />
      <JourneyReveal />
      <HeaderTheme />
      <MotionSetup />
    </div>
  );
}




