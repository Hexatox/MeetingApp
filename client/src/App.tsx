import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MediaProvider } from './context/MediaContext';
import { AuthProvider } from './context/AuthContext';
import { Home } from './pages/Home';
import { Room } from './pages/Room';

export function App() {
  return (
    <AuthProvider><MediaProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/room/:code" element={<Room />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </MediaProvider></AuthProvider>
  );
}

export default App;
