Download Client Lite
https://crossmatch.hid.gl/lite-client/

# Download and install NBIS (Linux/Unix)

# Clone from GitHub mirror

git clone https://github.com/lessandro/nbis.git
cd nbis

# Or download the specific release

wget https://github.com/lessandro/nbis/archive/refs/heads/master.zip
unzip master.zip
cd nbis-master

# Navigate to the NBIS directory

cd nbis # or whatever directory name

# Create the directory and set permissions

sudo mkdir -p /usr/local/nbis
sudo chown $USER:$USER /usr/local/nbis

# Or run setup with directory creation

sudo ./setup.sh /usr/local/nbis --create

# Install build essentials

sudo apt-get update
sudo apt-get install -y build-essential gcc make

# Install X11 libraries (required for NBIS)

sudo apt-get install -y libx11-dev

# Install other dependencies

sudo apt-get install -y cmake libc6-dev libc6-dev-i386 g++-multilib

# From the nbis directory you're currently in

pwd # Should show: /mnt/c/vm/server/\_\_fing/new/backend/nbis

# Option 1: Install to custom directory with all options

sudo ./setup.sh /usr/local/nbis --64

# Option 2: If you want standard libraries included

sudo ./setup.sh /usr/local/nbis --STDLIBS --64

# If on 32-bit system, replace --64 with --32

sudo apt-get install -y cmake

cd to nbis

make config

make it

# Stop the current build (Ctrl+C if still running)

# Go to nbis root directory

cd /mnt/c/vm/server/\_\_fing/new/backend/nbis

# Clean everything

make clean

# Build ONLY the components you need

# Step 1: Build common libraries

cd commonnbis
make
cd ..

# Step 2: Build mindtct

cd mindtct
make
cd ..

# Step 3: Build bozorth3

cd bozorth3
make
cd ..

# Step 4: Install binaries

sudo mkdir -p /usr/local/nbis/bin
sudo cp mindtct/bin/mindtct /usr/local/nbis/bin/
sudo cp bozorth3/bin/bozorth3 /usr/local/nbis/bin/

# Step 5: Make executable

sudo chmod +x /usr/local/nbis/bin/mindtct
sudo chmod +x /usr/local/nbis/bin/bozorth3

# Step 6: Add to PATH

export PATH=$PATH:/usr/local/nbis/bin
echo 'export PATH=$PATH:/usr/local/nbis/bin' >> ~/.bashrc
source ~/.bashrc

# Step 7: Verify

mindtct
bozorth3

<!-- # Install

sudo make install LIBNBIS=/usr/local/nbis

if an2k error occurs
cd nbis/an2k/src/bin/histogen

# Edit the chkfile.c file to fix the multiple definition

sed -i 's/^HISTO_HEAD \*histo_head;/extern HISTO_HEAD \*histo_head;/g' chkfile.c

# Go back and rebuild

cd /mnt/c/vm/server/\_\_fing/new/backend/nbis
make it

# Verify

which mindtct
which bozorth3
mindtct
bozorth3 -->

<!-- # Make the entire NBIS installation

sudo make it

# Install the compiled binaries

sudo make install LIBNBIS=/usr/local/nbis -->
