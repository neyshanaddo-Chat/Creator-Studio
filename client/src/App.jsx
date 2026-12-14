import { Routes, Route, Navigate } from 'react-router-dom';
import { useApp } from './lib/store.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Projects from './pages/Projects.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import AssetLibrary from './pages/AssetLibrary.jsx';
import StyleLibrary from './pages/StyleLibrary.jsx';
import Settings from './pages/Settings.jsx';
import CharacterStudio from './pages/CharacterStudio.jsx';
import GraphicDesign from './pages/GraphicDesign.jsx';
import ImageStudio from './pages/ImageStudio.jsx';
import DesignEditor from './pages/DesignEditor.jsx';
import WebsiteStudio from './pages/WebsiteStudio.jsx';
import WorkspaceHome from './pages/WorkspaceHome.jsx';
import AppStudio from './pages/AppStudio.jsx';
import MusicStudio from './pages/MusicStudio.jsx';
import VideoStudio from './pages/VideoStudio.jsx';
import MarketingStudio from './pages/MarketingStudio.jsx';
import GameStudio from './pages/GameStudio.jsx';

export default function App() {
  const { user } = useApp();
  if (user === undefined) return <div className="auth-wrap"><div className="spinner" /></div>;
  if (!user) return <Login />;
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:id" element={<ProjectDetail />} />
        <Route path="/assets" element={<AssetLibrary />} />
        <Route path="/styles" element={<StyleLibrary />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/studio/character" element={<CharacterStudio />} />
        <Route path="/studio/character/:characterId" element={<CharacterStudio />} />
        <Route path="/studio/graphic" element={<GraphicDesign />} />
        <Route path="/studio/graphic/design/:designId" element={<DesignEditor />} />
        <Route path="/studio/website" element={<WebsiteStudio />} />
        <Route path="/studio/website/:websiteId" element={<WebsiteStudio />} />
        <Route path="/studio/app" element={<AppStudio />} />
        <Route path="/studio/app/:appId" element={<AppStudio />} />
        <Route path="/studio/music" element={<MusicStudio />} />
        <Route path="/studio/music/:songId" element={<MusicStudio />} />
        <Route path="/studio/video" element={<VideoStudio />} />
        <Route path="/studio/video/:videoId" element={<VideoStudio />} />
        <Route path="/studio/image" element={<ImageStudio />} />
        <Route path="/studio/image/:photoId" element={<ImageStudio />} />
        <Route path="/studio/marketing" element={<MarketingStudio />} />
        <Route path="/studio/marketing/:campaignId" element={<MarketingStudio />} />
        <Route path="/studio/game" element={<GameStudio />} />
        <Route path="/studio/game/:gameId" element={<GameStudio />} />
        <Route path="/studio/:workspace" element={<WorkspaceHome />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
