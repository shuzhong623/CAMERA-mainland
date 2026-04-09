import React from 'react';
import AICameraTutor from './modules/ai-camera-tutor/AICameraTutor';

export default function App() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
      <div className="page" style={{ flex: 1 }}>
        <AICameraTutor />
      </div>
    </div>
  );
}
