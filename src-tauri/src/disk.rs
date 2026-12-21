//! Physical storage identity is only used for scheduling, never authorization.

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Auto,
    Hdd,
    Ssd,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Device {
    pub number: Option<u32>,
    pub fast: bool,
}

impl Device {
    pub const UNKNOWN: Self = Self {
        number: None,
        fast: false,
    };

    pub fn limit(self, mode: Mode, cpu: usize, max_lanes: usize) -> usize {
        if self.number.is_some() && (mode == Mode::Ssd || (mode == Mode::Auto && self.fast)) {
            cpu.min(max_lanes)
        } else {
            1
        }
    }
}

#[derive(Default)]
pub struct Devices {
    #[cfg(windows)]
    volumes: std::collections::HashMap<Vec<u16>, Device>,
}

impl Devices {
    pub fn resolve(&mut self, path: &std::path::Path) -> Device {
        #[cfg(windows)]
        {
            let Some(mount) = volume_mount(path) else {
                return Device::UNKNOWN;
            };
            *self
                .volumes
                .entry(mount)
                .or_insert_with_key(|mount| identify_volume(mount).unwrap_or(Device::UNKNOWN))
        }
        #[cfg(not(windows))]
        {
            let _ = path;
            // Filesystem device numbers can identify partitions, not physical media.
            Device::UNKNOWN
        }
    }
}

#[cfg(windows)]
fn volume_mount(path: &std::path::Path) -> Option<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetVolumePathNameW;
    // Resolve junctions and mounted volumes before asking Windows for the
    // volume root. A drive letter alone is not a physical disk identity.
    let path = path.canonicalize().ok()?;
    let input: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut mount = vec![0u16; 32768];
    if unsafe { GetVolumePathNameW(input.as_ptr(), mount.as_mut_ptr(), mount.len() as u32) } == 0 {
        return None;
    }
    let end = mount.iter().position(|&c| c == 0)?;
    mount.truncate(end + 1);
    Some(mount)
}

#[cfg(windows)]
fn identify_volume(mount: &[u16]) -> Option<Device> {
    use std::{
        fs::OpenOptions,
        mem::size_of,
        os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
        ptr,
    };
    use windows_sys::Win32::{
        Storage::FileSystem::{
            GetVolumeNameForVolumeMountPointW, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
        },
        System::{Ioctl::*, IO::DeviceIoControl},
    };

    fn query<T: Default>(
        file: &std::fs::File,
        code: u32,
        property: Option<&STORAGE_PROPERTY_QUERY>,
    ) -> Option<T> {
        let mut result = T::default();
        let mut returned = 0;
        let (input, size) = property.map_or((ptr::null(), 0), |q| {
            (
                ptr::from_ref(q).cast(),
                size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            )
        });
        let output_size = size_of::<T>() as u32;
        // All buffers are initialized SDK structures of the declared size.
        let ok = unsafe {
            DeviceIoControl(
                file.as_raw_handle(),
                code,
                input,
                size,
                ptr::from_mut(&mut result).cast(),
                output_size,
                &mut returned,
                ptr::null_mut(),
            )
        };
        (ok != 0 && returned >= output_size).then_some(result)
    }

    let mut guid = [0u16; 128];
    if unsafe {
        GetVolumeNameForVolumeMountPointW(mount.as_ptr(), guid.as_mut_ptr(), guid.len() as u32)
    } == 0
    {
        return None;
    }
    let end = guid.iter().position(|&c| c == 0)?;
    let volume = String::from_utf16(&guid[..end]).ok()?;
    // Open for metadata queries only, with no read/write access requested.
    let file = OpenOptions::new()
        .access_mode(0)
        .share_mode(7)
        .open(volume.trim_end_matches('\\'))
        .ok()?;
    let extents: VOLUME_DISK_EXTENTS = query(&file, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, None)?;
    // Multi-extent / unsupported / remote volumes share the conservative
    // lane, including when the initial query needs a larger buffer.
    if extents.NumberOfDiskExtents != 1 {
        return None;
    }
    let number = extents.Extents[0].DiskNumber;
    let property = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceSeekPenaltyProperty,
        QueryType: PropertyStandardQuery,
        ..Default::default()
    };
    let seek: Option<DEVICE_SEEK_PENALTY_DESCRIPTOR> =
        query(&file, IOCTL_STORAGE_QUERY_PROPERTY, Some(&property));
    let fast = seek.is_some_and(|d| {
        d.Size as usize >= size_of::<DEVICE_SEEK_PENALTY_DESCRIPTOR>() && !d.IncursSeekPenalty
    });
    Some(Device {
        number: Some(number),
        fast,
    })
}
