import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { InstallGuide } from "../src/components/InstallGuide";

function Harness() {
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [userId, setUserId] = useState("guide-test-a");
  window.setGuideReady = setReady;
  window.setGuideBlocked = setBlocked;
  window.setGuideUser = setUserId;
  return React.createElement(InstallGuide, { userId, ready, blocked, key: userId });
}

const host = document.createElement("div");
host.id = "install-guide-test-host";
document.body.append(host);
createRoot(host).render(React.createElement(Harness));
