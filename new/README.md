npm init -y

npm install --global --production windows-build-tools

Download Visual Studio: https://visualstudio.microsoft.com/downloads/

Download Python: https://www.python.org/downloads/windows/

npm config set msvs_version 2022

Press windows, search for "Developer Command Prompt for VS 2022"

Then open as admin

# Install the C++ Build Tools and SDK while installing the Visual Studio Installer

Step 1: Open the Visual Studio Installer
Click the Start Menu.
Type Visual Studio Installer and open it.
You will see your installed version, "Visual Studio Community 2022 Preview". Find it and click the "Modify" button.
Step 2: Install the C++ Build Tools and SDK
The installer will open. Click on the "Individual components" tab at the top.
In the search bar, type MSVC.
Find the latest C++ build tools. It will be named something like "MSVC v143 - VS 2022 C++ x64/x86 build tools (Latest)". Check the box next to it.
In the search bar, now type SDK.
Find the latest Windows SDK. It will be named something like "Windows 11 SDK (10.0.22621.0)". Check the box next to it.
Your screen should look similar to this (versions might be slightly different):
Click the "Modify" button in the bottom right corner. The installer will now download and install these specific, missing components.

# Add Windows SDK

Step 1: Open the Visual Studio Installer Again
Click the Start Menu.
Type Visual Studio Installer and open it.
Find your "Visual Studio Community 2022 Preview" installation and click the "Modify" button.
Step 2: Add the Windows SDK Component
The installer will open. Click on the "Individual components" tab at the top.
Scroll down or use the search bar to find the section titled "SDKs, libraries, and frameworks".
Find the latest Windows SDK in the list. It will be named something like "Windows 11 SDK (10.0.22621.0)" or "Windows 10 SDK".
Check the box next to the latest version.
Click the "Modify" button in the bottom right corner. The installer will download and add the Windows SDK to your Visual Studio installation.

npm install express cors mongoose dotenv uareu-node socket.io
