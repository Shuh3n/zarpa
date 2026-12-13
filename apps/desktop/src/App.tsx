import logo from "./logo-mark.svg";
import "./App.css";

/** Placeholder shell until the Receive screen lands (roadmap F3). */
export default function App() {
  return (
    <main className="app-placeholder">
      <img className="app-placeholder__logo" src={logo} alt="" />
      <h1 className="app-placeholder__title">Zarpa</h1>
      <p className="app-placeholder__text">Send files between PC, iPhone and Android.</p>
    </main>
  );
}
