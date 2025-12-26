import * as pulumi from "@pulumi/pulumi";
import * as resources from "@pulumi/azure-native/resources";
import * as storage from "@pulumi/azure-native/storage";
import * as sql from "@pulumi/azure-native/sql";
import * as web from "@pulumi/azure-native/web";

const stack = pulumi.getStack();

// Create an Azure Resource Group
const resourceGroup = new resources.ResourceGroup("rg-devtrisresourcemanger-rg", {
    resourceGroupName: `rg-devtrisresourcemanger-rg-${stack}`,
    location: "centralus",
});

// ============================================
// Storage Account for Logos
// ============================================
const storageAccount = new storage.StorageAccount("resorucemanagerstorage", {
    accountName: `resorucemanagerstorage`, // Match existing Azure name (note: has typo but keeping for consistency)
    resourceGroupName: resourceGroup.name,
    location: resourceGroup.location,
    sku: {
        name: storage.SkuName.Standard_LRS,
    },
    kind: storage.Kind.StorageV2,
    allowBlobPublicAccess: false,
    minimumTlsVersion: "TLS1_2",
    enableHttpsTrafficOnly: true,
    accessTier: storage.AccessTier.Hot,
    allowSharedKeyAccess: true,
    largeFileSharesState: storage.LargeFileSharesState.Enabled,
    networkRuleSet: {
        bypass: storage.Bypass.AzureServices,
        defaultAction: storage.DefaultAction.Deny,
        ipRules: [
            { iPAddressOrRange: "73.168.164.28", action: storage.Action.Allow },
        ],
        virtualNetworkRules: [],
    },
    encryption: {
        keySource: storage.KeySource.Microsoft_Storage,
        services: {
            blob: { enabled: true, keyType: storage.KeyType.Account },
            file: { enabled: true, keyType: storage.KeyType.Account },
        },
    },
});

// Blob Service with retention policies
const blobService = new storage.BlobServiceProperties("blobService", {
    resourceGroupName: resourceGroup.name,
    accountName: storageAccount.name,
    blobServicesName: "default",
    containerDeleteRetentionPolicy: {
        enabled: true,
        days: 7,
    },
    deleteRetentionPolicy: {
        enabled: true,
        days: 7,
    },
});

// Blob Container for logos
const logosContainer = new storage.BlobContainer("logos", {
    containerName: "logos",
    resourceGroupName: resourceGroup.name,
    accountName: storageAccount.name,
    publicAccess: storage.PublicAccess.None, // No public access
});

// ============================================
// Azure SQL Server & Database
// ============================================
const config = new pulumi.Config();
const sqlPassword = config.requireSecret("sqlPassword");

const sqlServer = new sql.Server("sql-devtrisdb-dev", {
    serverName: "devtrisdb-dev", // Match existing Azure resource
    resourceGroupName: resourceGroup.name,
    location: resourceGroup.location,
    administratorLogin: "nselewa",
    administratorLoginPassword: sqlPassword,
    version: "12.0",
    minimalTlsVersion: "1.2",
    publicNetworkAccess: sql.ServerPublicNetworkAccessFlag.Enabled,
    restrictOutboundNetworkAccess: sql.ServerNetworkAccessFlag.Disabled,
    administrators: {
        administratorType: sql.AdministratorType.ActiveDirectory,
        principalType: sql.PrincipalType.User,
        login: "nselewa@hotmail.com",
        sid: "5b9eafd5-6f30-4d09-a6c6-e0ed6fa18f86",
        tenantId: "d3096689-0344-4125-a475-56299a01c144",
        azureADOnlyAuthentication: false,
    },
});

const database = new sql.Database("db-devtris", {
    databaseName: "devtrisdb",
    resourceGroupName: resourceGroup.name,
    serverName: sqlServer.name,
    location: resourceGroup.location,
    sku: {
        name: "GP_S_Gen5", // Serverless Gen5
        tier: "GeneralPurpose",
        family: "Gen5",
        capacity: 2,
    },
    collation: "SQL_Latin1_General_CP1_CI_AS",
    catalogCollation: sql.CatalogCollationType.SQL_Latin1_General_CP1_CI_AS,
    maxSizeBytes: 34359738368,
    zoneRedundant: false,
    readScale: sql.DatabaseReadScale.Disabled,
    autoPauseDelay: 60,
    minCapacity: 0.5,
    requestedBackupStorageRedundancy: sql.BackupStorageRedundancy.Local,
    isLedgerOn: false,
    useFreeLimit: true,
    freeLimitExhaustionBehavior: sql.FreeLimitExhaustionBehavior.AutoPause,
    availabilityZone: sql.AvailabilityZoneType.NoPreference,
});

// Short-term backup retention policy
const backupPolicy = new sql.BackupShortTermRetentionPolicy("backup-policy", {
    resourceGroupName: resourceGroup.name,
    serverName: sqlServer.name,
    databaseName: database.name,
    policyName: "default",
    retentionDays: 7,
    diffBackupIntervalInHours: 12,
});

// Transparent Data Encryption
const tde = new sql.TransparentDataEncryption("tde", {
    resourceGroupName: resourceGroup.name,
    serverName: sqlServer.name,
    databaseName: database.name,
    tdeName: "current",
    state: sql.TransparentDataEncryptionState.Enabled,
});

// Allow Azure services to access SQL
const firewallRuleAzure = new sql.FirewallRule("allow-azure-services", {
    firewallRuleName: "AllowAllWindowsAzureIps",
    resourceGroupName: resourceGroup.name,
    serverName: sqlServer.name,
    startIpAddress: "0.0.0.0",
    endIpAddress: "0.0.0.0",
});

// Client IP firewall rule
const firewallRuleClient = new sql.FirewallRule("client-ip", {
    firewallRuleName: "ClientIPAddress_2025-12-23_9-57-52",
    resourceGroupName: resourceGroup.name,
    serverName: sqlServer.name,
    startIpAddress: "174.62.255.24",
    endIpAddress: "174.62.255.24",
});

// ============================================
// Static Web App (Angular) - defined first for CORS reference
// ============================================
const staticWebApp = new web.StaticSite("swa-devtris", {
    name: "devtripwebapp", // Match existing Azure resource name
    resourceGroupName: resourceGroup.name,
    location: "Central US",
    sku: {
        name: "Free",
        tier: "Free",
    },
    repositoryUrl: "https://github.com/nselewa/ResourceManager",
    branch: stack === "prod" ? "master" : "development",
    stagingEnvironmentPolicy: web.StagingEnvironmentPolicy.Enabled,
    allowConfigFileUpdates: true,
    provider: "GitHub",
    enterpriseGradeCdnStatus: web.EnterpriseGradeCdnStatus.Disabled,
});

// ============================================
// App Service Plan & Web App (.NET API)
// ============================================
const appServicePlan = new web.AppServicePlan("plan-devtris", {
    name: "devtriplinuxpriceplan", // Match existing Azure resource
    resourceGroupName: resourceGroup.name,
    location: "Central US",
    kind: "linux",
    reserved: true,
    sku: {
        name: "F1",
        tier: "Free",
        size: "F1",
        family: "F",
        capacity: 1,
    },
    perSiteScaling: false,
    elasticScaleEnabled: false,
    maximumElasticWorkerCount: 1,
    isSpot: false,
    isXenon: false,
    hyperV: false,
    targetWorkerCount: 0,
    targetWorkerSizeId: 0,
    zoneRedundant: false,
});

const webApp = new web.WebApp("api-devtris", {
    name: "devtrisapi", // Match existing Azure resource
    resourceGroupName: resourceGroup.name,
    location: "Central US",
    kind: "app,linux",
    serverFarmId: appServicePlan.id,
    enabled: true,
    reserved: true,
    isXenon: false,
    hyperV: false,
    scmSiteAlsoStopped: false,
    clientAffinityEnabled: false,
    clientCertEnabled: false,
    clientCertMode: web.ClientCertMode.Required,
    hostNamesDisabled: false,
    containerSize: 0,
    dailyMemoryTimeQuota: 0,
    httpsOnly: true,
    redundancyMode: web.RedundancyMode.None,
    publicNetworkAccess: "Enabled",
    storageAccountRequired: false,
    keyVaultReferenceIdentity: "SystemAssigned",
    siteConfig: {
        linuxFxVersion: "DOTNETCORE|10.0",
        numberOfWorkers: 1,
        acrUseManagedIdentityCreds: false,
        alwaysOn: false,
        http20Enabled: false,
        requestTracingEnabled: false,
        remoteDebuggingEnabled: false,
        httpLoggingEnabled: false,
        detailedErrorLoggingEnabled: false,
        use32BitWorkerProcess: true,
        webSocketsEnabled: false,
        managedPipelineMode: web.ManagedPipelineMode.Integrated,
        loadBalancing: web.SiteLoadBalancing.LeastRequests,
        autoHealEnabled: false,
        vnetRouteAllEnabled: false,
        cors: {
            allowedOrigins: [
                "https://calm-stone-07ccb3f10.4.azurestaticapps.net",
            ],
            supportCredentials: false,
        },
        localMySqlEnabled: false,
        minTlsVersion: "1.2",
        scmMinTlsVersion: "1.2",
        ftpsState: web.FtpsState.FtpsOnly,
    },
});

// App Settings for Web App
const webAppSettings = new web.WebAppApplicationSettings("api-settings", {
    name: webApp.name,
    resourceGroupName: resourceGroup.name,
    properties: {
        "ASPNETCORE_ENVIRONMENT": "Production",
        "ConnectionStrings__DefaultConnection": pulumi.interpolate`Server=tcp:${sqlServer.fullyQualifiedDomainName},1433;Initial Catalog=devtrisdb;Persist Security Info=False;User ID=nselewa;Password=${sqlPassword};MultipleActiveResultSets=False;Encrypt=True;TrustServerCertificate=False;Connection Timeout=30;`,
    },
});

// ============================================
// Exports
// ============================================
export const resourceGroupName = resourceGroup.name;
export const storageAccountName = storageAccount.name;
export const storageConnectionString = pulumi.all([resourceGroup.name, storageAccount.name]).apply(([rgName, saName]) =>
    storage.listStorageAccountKeys({ resourceGroupName: rgName, accountName: saName }).then(keys =>
        `DefaultEndpointsProtocol=https;AccountName=${saName};AccountKey=${keys.keys[0].value};EndpointSuffix=core.windows.net`
    )
);
export const sqlServerFqdn = sqlServer.fullyQualifiedDomainName;
export const webAppUrl = pulumi.interpolate`https://${webApp.defaultHostName}`;
export const staticWebAppUrl = pulumi.interpolate`https://${staticWebApp.defaultHostname}`;